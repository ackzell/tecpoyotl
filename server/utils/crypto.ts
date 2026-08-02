import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'

const ALGORITHM = 'aes-256-gcm'

function getKey(): Buffer {
  const secret = process.env.ENCRYPTION_KEY
  if (!secret) {
    throw new Error(
      'ENCRYPTION_KEY is not set. Copy .env.example to .env and configure it before starting the server.',
    )
  }
  return createHash('sha256').update(secret).digest()
}

/**
 * Encrypt a JSON-serializable value (AES-256-GCM) for storage in the
 * `platform_connections.credentials` column. Never store plaintext secrets.
 *
 * Output format: `<base64 iv>:<base64 auth tag>:<base64 ciphertext>`
 */
export function encrypt(value: unknown): string {
  const key = getKey()
  const iv = randomBytes(12)
  const cipher = createCipheriv(ALGORITHM, key, iv)
  const plaintext = JSON.stringify(value)
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ])
  const authTag = cipher.getAuthTag()
  return [
    iv.toString('base64'),
    authTag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':')
}

/**
 * Decrypt a string produced by `encrypt`. Throws if the payload is malformed
 * or tampered with (auth tag mismatch).
 */
export function decrypt<T = unknown>(value: string): T {
  const key = getKey()
  const [ivB64, tagB64, dataB64] = value.split(':')
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error('Invalid encrypted payload')
  }
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, 'base64'))
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ])
  return JSON.parse(decrypted.toString('utf8')) as T
}
