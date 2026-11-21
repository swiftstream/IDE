export type PureArgumentKind = 'build' | 'run'

export function pureArgumentSettingKey(release: boolean, kind: PureArgumentKind): string {
    const configuration = release ? 'release' : 'debug'
    const argumentKind = kind === 'build' ? 'Build' : 'Run'
    return `swift.${configuration}${argumentKind}Arguments`
}

export function parseCommandLineArguments(input: string): string[] {
    const args: string[] = []
    let current = ''
    let quote: "'" | '"' | undefined
    let escaping = false
    let tokenStarted = false

    for (const character of input) {
        if (escaping) {
            current += character
            escaping = false
            tokenStarted = true
            continue
        }
        if (character === '\\') {
            escaping = true
            tokenStarted = true
            continue
        }
        if (quote) {
            if (character === quote) {
                quote = undefined
            } else {
                current += character
            }
            tokenStarted = true
            continue
        }
        if (character === "'" || character === '"') {
            quote = character
            tokenStarted = true
            continue
        }
        if (/\s/.test(character)) {
            if (tokenStarted) {
                args.push(current)
                current = ''
                tokenStarted = false
            }
            continue
        }
        current += character
        tokenStarted = true
    }

    if (escaping) throw new Error('Trailing escape character')
    if (quote) throw new Error('Unterminated quote')
    if (tokenStarted) args.push(current)

    return args
}

const reservedSwiftBuildOptions = new Set([
    '--',
    '-c',
    '--configuration',
    '--product',
    '--target',
    '--build-path',
    '--scratch-path',
    '--package-path',
    '--swift-sdk',
    '--triple',
    '--destination',
    '--arch'
])

export function validateAdditionalSwiftBuildArguments(args: string[]): void {
    for (const argument of args) {
        const equalsIndex = argument.indexOf('=')
        const option = equalsIndex === -1 ? argument : argument.slice(0, equalsIndex)
        if (reservedSwiftBuildOptions.has(option)) {
            throw new Error(`Swift Stream owns structural SwiftPM option "${option}"`)
        }
    }
}
