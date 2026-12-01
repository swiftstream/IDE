import * as crypto from 'crypto'
import * as fs from 'fs'

export type WebRuntimeStartTaskMigrationResult = 'missing' | 'current' | 'migratedLegacy' | 'preservedCustom'

// SHA-256 of the startTask.js that this IDE generated for Web projects before the
// JavaScriptKit 0.64 no-BridgeJS bjs fallback was added to the canonical carrier.
// Only bytes with exactly this identity are ever replaced by the automatic migration.
export const legacyGeneratedStartTaskSha256 = 'a36db92fde9076950a587921f3ae914e35216bf1b7c54810a7f9d5270bd0dcc3'

export function sha256File(filePath: string): string {
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

// Low-level migration copy gate. Overwrites the project helper with the canonical
// bytes only when the project helper hash is the explicitly accepted legacy hash,
// and verifies the post-copy hash equals the canonical hash. Any other project
// bytes are never touched: a mismatch throws instead of overwriting.
export function copyCanonicalStartTaskOverAcceptedLegacy(options: {
    projectStartTaskPath: string,
    canonicalStartTaskPath: string,
    acceptedLegacySha256: string
}): void {
    if (!fs.existsSync(options.projectStartTaskPath))
        throw new Error(`Web runtime migration refused: project startTask.js is absent at ${options.projectStartTaskPath}`)
    if (!fs.existsSync(options.canonicalStartTaskPath))
        throw new Error(`Web runtime migration failed: canonical startTask.js is absent at ${options.canonicalStartTaskPath}`)
    const canonicalSha256 = sha256File(options.canonicalStartTaskPath)
    const projectSha256 = sha256File(options.projectStartTaskPath)
    if (projectSha256 !== options.acceptedLegacySha256)
        throw new Error(`Web runtime migration refused: project startTask.js hash ${projectSha256} is not the accepted legacy hash ${options.acceptedLegacySha256}`)
    fs.copyFileSync(options.canonicalStartTaskPath, options.projectStartTaskPath)
    if (sha256File(options.projectStartTaskPath) !== canonicalSha256)
        throw new Error(`Web runtime migration failed: post-copy hash mismatch for ${options.projectStartTaskPath}`)
}

// Hash-gated migration of the generated Web runtime carrier (WebSources/wasi/startTask.js):
// - missing: the project helper is absent, nothing is created or written;
// - current: the helper already matches the canonical bytes, no rewrite;
// - migratedLegacy: the exact known IDE-generated legacy bytes are replaced with the
//   canonical bytes and the post-copy identity is verified;
// - preservedCustom: any other bytes are treated as user-customized and are never
//   overwritten. Classification uses SHA-256 only, no timestamps, no text heuristics.
// `legacySha256` defaults to the frozen generated-legacy hash; it exists as a seam
// for focused tests of the classification algorithm.
export function migrateWebRuntimeStartTask(options: {
    projectStartTaskPath: string,
    canonicalStartTaskPath: string,
    legacySha256?: string
}): WebRuntimeStartTaskMigrationResult {
    const legacySha256 = options.legacySha256 ?? legacyGeneratedStartTaskSha256
    if (!fs.existsSync(options.projectStartTaskPath)) return 'missing'
    if (!fs.existsSync(options.canonicalStartTaskPath))
        throw new Error(`Web runtime migration failed: canonical startTask.js is absent at ${options.canonicalStartTaskPath}`)
    const canonicalSha256 = sha256File(options.canonicalStartTaskPath)
    const projectSha256 = sha256File(options.projectStartTaskPath)
    if (projectSha256 === canonicalSha256) return 'current'
    if (projectSha256 === legacySha256) {
        copyCanonicalStartTaskOverAcceptedLegacy({
            projectStartTaskPath: options.projectStartTaskPath,
            canonicalStartTaskPath: options.canonicalStartTaskPath,
            acceptedLegacySha256: legacySha256
        })
        return 'migratedLegacy'
    }
    return 'preservedCustom'
}
