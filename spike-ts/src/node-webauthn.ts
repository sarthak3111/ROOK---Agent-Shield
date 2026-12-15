import crypto from "node:crypto";

/**
 * Pure Node.js P-256 (secp256r1) WebAuthn implementation compatible with
 * SmartAccountKit's `webAuthn` config option and Soroban's WebAuthn verifier.
 */
export interface NodePasskeyCredential {
  credentialId: string;
  publicKeyRaw: Uint8Array;
  privateKey: crypto.KeyObject;
}

function toBase64Url(buf: Uint8Array | Buffer): string {
  return Buffer.from(buf).toString("base64url");
}

function fromBase64Url(str: string): Buffer {
  return Buffer.from(str, "base64url");
}

export function createNodeWebAuthnProvider(origin = "https://agentshield.local", rpId = "agentshield.local") {
  const credentials = new Map<string, NodePasskeyCredential>();
  let signCounter = 1;

  return {
    credentials,
    webAuthn: {
      async startRegistration({ optionsJSON }: { optionsJSON: any }) {
        const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
          namedCurve: "prime256v1",
        });

        const spkiDer = publicKey.export({ type: "spki", format: "der" });
        // Extract uncompressed 65-byte EC point (0x04 || X || Y) from SPKI DER tail
        const rawPoint = new Uint8Array(spkiDer.subarray(spkiDer.length - 65));
        if (rawPoint[0] !== 0x04) {
          throw new Error("Expected uncompressed P-256 public key");
        }

        const credentialIdBytes = crypto.randomBytes(32);
        const credentialId = toBase64Url(credentialIdBytes);

        credentials.set(credentialId, {
          credentialId,
          publicKeyRaw: rawPoint,
          privateKey,
        });

        const clientData = JSON.stringify({
          type: "webauthn.create",
          challenge: optionsJSON.challenge,
          origin,
          crossOrigin: false,
        });

        return {
          id: credentialId,
          rawId: credentialId,
          type: "public-key" as const,
          authenticatorAttachment: "platform" as const,
          clientExtensionResults: {},
          response: {
            clientDataJSON: toBase64Url(Buffer.from(clientData, "utf8")),
            attestationObject: toBase64Url(Buffer.from("mock-attestation")),
            publicKey: toBase64Url(rawPoint),
            publicKeyAlgorithm: -7,
            transports: ["internal" as const],
          },
        };
      },

      async startAuthentication({ optionsJSON }: { optionsJSON: any }) {
        const allowedId = optionsJSON.allowCredentials?.[0]?.id;
        const cred =
          (allowedId ? credentials.get(allowedId) : undefined) ??
          credentials.values().next().value;

        if (!cred) {
          throw new Error("No Node WebAuthn credential registered");
        }

        const rpIdHash = crypto
          .createHash("sha256")
          .update(optionsJSON.rpId || rpId, "utf8")
          .digest();

        // Flags: UP (0x01) | UV (0x04) | BE (0x08) | BS (0x10) = 0x1d
        const flags = Buffer.from([0x1d]);
        const counterBuf = Buffer.alloc(4);
        counterBuf.writeUInt32BE(signCounter++, 0);
        const authenticatorData = Buffer.concat([rpIdHash, flags, counterBuf]);

        const clientDataJSON = Buffer.from(
          JSON.stringify({
            type: "webauthn.get",
            challenge: optionsJSON.challenge,
            origin,
            crossOrigin: false,
          }),
          "utf8"
        );

        const clientDataHash = crypto.createHash("sha256").update(clientDataJSON).digest();
        const signedMessage = Buffer.concat([authenticatorData, clientDataHash]);

        // ECDSA P-256 SHA-256 produces DER signature (smart-account-kit compacts & normalizes low-S)
        const derSignature = crypto.sign("sha256", signedMessage, cred.privateKey);

        return {
          id: cred.credentialId,
          rawId: cred.credentialId,
          type: "public-key" as const,
          authenticatorAttachment: "platform" as const,
          clientExtensionResults: {},
          response: {
            clientDataJSON: toBase64Url(clientDataJSON),
            authenticatorData: toBase64Url(authenticatorData),
            signature: toBase64Url(derSignature),
            userHandle: toBase64Url(Buffer.from("owner")),
          },
        };
      },
    },
  };
}
