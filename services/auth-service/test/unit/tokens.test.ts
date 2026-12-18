import { createHash, generateKeyPairSync } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { decodeJwt, decodeProtectedHeader } from "jose";
import { hashRefreshToken, newRefreshToken, publicJwks, resetKeyCache, signAccessToken } from "../../src/security/tokens.js";
import { resetEnvCache } from "../../src/config/env.js";

beforeAll(() => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.PG_SVC_AUTH_PASSWORD = "test";
  process.env.JWT_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  process.env.JWT_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" }).toString();
  process.env.JWT_KEY_ID = "test-key";
  resetEnvCache();
  resetKeyCache();
});

describe("signAccessToken()", () => {
  it("signe en RS256 avec le kid, et ne met rien de sensible dans le jeton", async () => {
    const { token, expiresIn } = await signAccessToken({
      sub: "u-1",
      roles: ["analyst"],
      ttlSeconds: 900,
    });
    expect(expiresIn).toBe(900);
    expect(decodeProtectedHeader(token)).toMatchObject({ alg: "RS256", kid: "test-key" });

    const payload = decodeJwt(token);
    expect(payload).toMatchObject({ sub: "u-1", roles: ["analyst"], iss: "market-auth", aud: "market" });
    expect(payload.exp! - payload.iat!).toBe(900);
    // Aucune donnée personnelle ni secret dans le jeton.
    expect(Object.keys(payload).sort()).toEqual(["aud", "exp", "iat", "iss", "jti", "roles", "sub"]);
  });

  it("ajoute les scopes pour un compte technique", async () => {
    const { token } = await signAccessToken({
      sub: "svc-orders",
      roles: ["service_account"],
      ttlSeconds: 300,
      scopes: ["inventory:reserve"],
    });
    expect(decodeJwt(token)).toMatchObject({ scopes: ["inventory:reserve"] });
  });

  it("donne deux jetons différents pour deux appels (jti aléatoire)", async () => {
    const a = await signAccessToken({ sub: "u-1", roles: ["admin"], ttlSeconds: 60 });
    const b = await signAccessToken({ sub: "u-1", roles: ["admin"], ttlSeconds: 60 });
    expect(a.token).not.toBe(b.token);
  });
});

describe("publicJwks()", () => {
  it("publie la clé publique, sans partie privée", async () => {
    const jwks = await publicJwks();
    expect(jwks.keys).toHaveLength(1);
    const key = jwks.keys[0]!;
    expect(key).toMatchObject({ kty: "RSA", alg: "RS256", use: "sig", kid: "test-key" });
    // `d`, `p`, `q` sont les composantes de la clé PRIVÉE : jamais exposées.
    for (const secret of ["d", "p", "q", "dp", "dq", "qi"]) {
      expect(key[secret]).toBeUndefined();
    }
  });
});

describe("refresh tokens", () => {
  it("ne stocke que le SHA-256 du jeton", () => {
    const { token, hash } = newRefreshToken();
    expect(token).toHaveLength(64);
    expect(hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(hash).not.toBe(token);
  });

  it("recalcule le même hash pour un même jeton", () => {
    const { token, hash } = newRefreshToken();
    expect(hashRefreshToken(token)).toBe(hash);
  });

  it("produit un jeton différent à chaque appel", () => {
    expect(newRefreshToken().token).not.toBe(newRefreshToken().token);
  });
});
