import forge from 'node-forge';

export interface GeneratedAndroidKeystore {
  keystoreBase64: string;
  keystorePassword: string;
  keyAlias: string;
  keyPassword: string;
  signatureChecksum: string;
  sha256Fingerprint: string;
  validUntilIso: string;
  p12Bytes: Uint8Array;
}

const PASSWORD_CHARS =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*()-_=+';

function generateSecurePassword(length = 24): string {
  const bytes = new Uint8Array(new ArrayBuffer(length));
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += PASSWORD_CHARS[bytes[i] % PASSWORD_CHARS.length];
  }
  return out;
}

function generatePositiveSerialHex(): string {
  const bytes = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(bytes);
  // Ensure MSB is 0 so ASN.1 DER INTEGER stays positive
  bytes[0] = (bytes[0] & 0x7f) || 0x01;
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Generates a permanent RSA-2048 PKCS#12 Android signing keystore entirely inside
 * the browser. Private keys never leave the user's device and are never uploaded.
 */
export async function generateAndroidKeystore(
  alias = 'pwxmdm',
  commonName = 'PWX Global MDM',
  organization = 'PWX Global'
): Promise<GeneratedAndroidKeystore> {
  const cleanAlias = alias.trim().replace(/[^A-Za-z0-9_-]/g, '') || 'pwxmdm';
  const password = generateSecurePassword(24);

  // Yield to the browser so button loading state renders cleanly before RSA generation
  const keyPair = await new Promise<forge.pki.rsa.KeyPair>((resolve, reject) => {
    forge.pki.rsa.generateKeyPair({ bits: 2048, workers: 0 }, (err, kp) => {
      if (err) reject(err);
      else resolve(kp);
    });
  });

  const cert = forge.pki.createCertificate();
  cert.publicKey = keyPair.publicKey;
  cert.serialNumber = generatePositiveSerialHex();
  const notBefore = new Date();
  const notAfter = new Date(notBefore.getTime());
  notAfter.setFullYear(notBefore.getFullYear() + 27);
  cert.validity.notBefore = notBefore;
  cert.validity.notAfter = notAfter;

  const attrs = [
    { name: 'commonName', value: commonName.trim() || 'PWX Global MDM' },
    { name: 'organizationName', value: organization.trim() || 'PWX Global' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: false },
  ]);
  cert.sign(keyPair.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keyPair.privateKey, [cert], password, {
    algorithm: 'aes256',
    friendlyName: cleanAlias,
    generateLocalKeyId: true,
  });

  const p12Der = forge.asn1.toDer(p12Asn1).getBytes();
  const p12Bytes = new Uint8Array(new ArrayBuffer(p12Der.length));
  for (let i = 0; i < p12Der.length; i++) {
    p12Bytes[i] = p12Der.charCodeAt(i);
  }

  // Compute Android PROVISIONING_DEVICE_ADMIN_SIGNATURE_CHECKSUM (SHA-256 of DER cert)
  const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const certBytes = new Uint8Array(new ArrayBuffer(certDer.length));
  for (let i = 0; i < certDer.length; i++) {
    certBytes[i] = certDer.charCodeAt(i);
  }
  const digestBuf = await crypto.subtle.digest('SHA-256', certBytes);
  const digestBytes = new Uint8Array(digestBuf);
  const signatureChecksum = bytesToBase64Url(digestBytes);
  const sha256Fingerprint = Array.from(digestBytes, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(':');

  return {
    keystoreBase64: bytesToBase64(p12Bytes),
    keystorePassword: password,
    keyAlias: cleanAlias,
    keyPassword: password,
    signatureChecksum,
    sha256Fingerprint,
    validUntilIso: notAfter.toISOString(),
    p12Bytes,
  };
}
