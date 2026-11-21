import * as fs from 'fs'
import * as path from 'path'
import { commands, ConfigurationChangeEvent, FileDeleteEvent, FileRenameEvent, TextDocument, window, workspace } from 'vscode'
import { isBuildingDebug, isFlashing, isHotRebuildEnabled, isResolvingPackages, isUpdatingPackages, LogLevel, print, Stream } from '../stream'
import { Dependency, SideTreeItem } from '../../sidebarTreeView'
import { ContextKey, extensionContext, isInContainer, projectDirectory, sidebarTreeView } from '../../extension'
import { DevContainerConfig, EmbeddedBranch } from '../../devContainerConfig'
import { AbortHandler } from '../../bash'
import { chooseScheme, EmbeddedStreamConfig, Scheme, SchemeBuildConfiguration } from '../../embeddedStreamConfig'
import { EmbeddedBuildTaskRunner } from '../../embeddedBuildTaskRunner'
import { buildCommand } from './commands/build'
import { pathToCompiledBinary, SwiftBuildMode } from '../../swift'
import { flashCommand } from './commands/flash'
import { cleanBuildCommand, configureBuildCommand, rebuildCommand } from './commands/maintenance'
import { detectEmbeddedBuildSystem, EmbeddedBuildSystem, resolveEmbeddedBuildFolder } from '../../embeddedBuildSystem'

export class EmbeddedStream extends Stream {
    branch: EmbeddedBranch = EmbeddedBranch.Unknown
    detectedBuildSystem: EmbeddedBuildSystem = EmbeddedBuildSystem.Unknown
    buildTaskRunner!: EmbeddedBuildTaskRunner

    constructor(overrideConfigure: boolean = false) {
        super(true)
        if (!overrideConfigure) this.configure()
    }

    configure() {
        super.configure()
        this.branch = DevContainerConfig.getEmbeddedBranch()
        this._detectBuildSystem()
        this.setContext(ContextKey.isEmbeddedStream, true)
        const isBuildButtonEnabled = workspace.getConfiguration().get('swift.showTopBuildButton') as boolean
        this.setContext(ContextKey.isNavigationBuildButtonEnabled, isBuildButtonEnabled ?? true)
        if (this.branch !== EmbeddedBranch.RASPBERRY) {
            const isFlashButtonEnabled = workspace.getConfiguration().get('swift.showTopFlashButton') as boolean
            this.setContext(ContextKey.isNavigationFlashButtonEnabled, isFlashButtonEnabled ?? true)
        }
        this.buildTaskRunner = new EmbeddedBuildTaskRunner()
        let autoselected = false
        EmbeddedStreamConfig.transaction(x => {
            autoselected = x.autoselectScheme()
        })
        if (autoselected) sidebarTreeView?.refresh()
        this.offerFirstBuildForAutocompleteIfNeeded()
    }

    private didOfferFirstBuildForAutocomplete = false

    private offerFirstBuildForAutocompleteIfNeeded(scheme: Scheme | undefined = this.selectedScheme()) {
        if (this.didOfferFirstBuildForAutocomplete || !scheme || !this.isFreshBuild(scheme)) return
        this.didOfferFirstBuildForAutocomplete = true
        window.showInformationMessage(
            `Build ${scheme.title} once to prepare build metadata and improve autocomplete?`,
            'Build'
        ).then(async action => {
            if (action === 'Build') await this.buildDebug()
        })
    }

    hasSwiftPackage(): boolean {
        return fs.existsSync(path.join(projectDirectory!, 'Package.swift'))
    }
    hasWokwiFile(): boolean {
        return fs.existsSync(path.join(projectDirectory!, 'diagram.json'))
    }

    private _detectBuildSystem() {
        const entries = fs.readdirSync(projectDirectory!, { withFileTypes: true })
        this.detectedBuildSystem = detectEmbeddedBuildSystem(this.branch, {
            hasSwiftPackage: entries.some(x => x.isFile() && x.name === 'Package.swift'),
            hasCMakeLists: entries.some(x => x.isFile() && x.name === 'CMakeLists.txt'),
            hasMakefile: entries.some(x => x.isFile() && x.name === 'Makefile'),
            shellScripts: entries
                .filter(x => x.isFile() && x.name.endsWith('.sh'))
                .map(x => x.name)
        })
    }

    async onDidChangeConfiguration(event: ConfigurationChangeEvent) {
        super.onDidChangeConfiguration(event)

    }

    buildFolder(scheme: Scheme): string {
        return resolveEmbeddedBuildFolder(this.branch, scheme.build.system, scheme.buildFolder)
    }

    isFreshBuild(scheme: Scheme): boolean {
        const folder = path.join(projectDirectory!, this.buildFolder(scheme))
        if (!fs.existsSync(folder)) return true
        if (!fs.statSync(folder).isDirectory()) return true
        return fs.readdirSync(folder).length === 0
    }

    isDebugBuilt(scheme: Scheme): boolean {
        if (scheme.build.system === EmbeddedBuildSystem.SwiftPM) {
            return fs.existsSync(pathToCompiledBinary({
                target: scheme.binaryName,
                mode: SwiftBuildMode.Standard,
                release: scheme.buildConfiguration == SchemeBuildConfiguration.Release
            }))
        } else if (scheme.flash) {
            for (let i = 0; i < scheme.flash.filesToCopy.length; i++) {
                const file = scheme.flash.filesToCopy[i]
                if (fs.existsSync(path.join(projectDirectory!, file)) === false)
                    return false
            }
            return true
        } else {
            const defaultFirmwareFile = this.defaultFirmwareFile(scheme)
            if (defaultFirmwareFile) {
                const fullPath = path.join(
                    projectDirectory!,
                    defaultFirmwareFile
                )
                return fs.existsSync(fullPath)
            }
        }
        return false
    }

    defaultFirmwareFile(scheme: Scheme): string | undefined {
        switch (this.branch) {
        case EmbeddedBranch.ESP32:
            return path.join(
                this.buildFolder(scheme),
                `${scheme.binaryName}.bin`
            )
        case EmbeddedBranch.NRF:
            return path.join(
                this.buildFolder(scheme),
                'zephyr',
                `${scheme.binaryName}.hex`
            )
        case EmbeddedBranch.RASPBERRY:
            return path.join(
                this.buildFolder(scheme),
                `${scheme.binaryName}.uf2`
            )
        case EmbeddedBranch.STM32:
            return path.join(
                this.buildFolder(scheme),
                `${scheme.binaryName}.hex`
            )
        }
        return undefined
    }

    registerCommands() {
        super.registerCommands()
        extensionContext.subscriptions.push(commands.registerCommand('BuildFirmware', async () => { await this.buildDebug() }))
        extensionContext.subscriptions.push(commands.registerCommand(this.debugSchemeElement().id, async () => await this.chooseScheme({ release: false }) ))
        extensionContext.subscriptions.push(commands.registerCommand('FlashFirmware', async () => { await this.flash() }))
        extensionContext.subscriptions.push(commands.registerCommand(this.flashElement().id, async () => await this.flash() ))
        extensionContext.subscriptions.push(commands.registerCommand(this.simulatorElement().id, async () => this.openSimulator() ))
        extensionContext.subscriptions.push(commands.registerCommand(SideTreeItem.ConfigureEmbeddedBuild, async () => {
            const scheme = await this.getSelectedSchemeOrChoose({ release: false })
            if (scheme) await configureBuildCommand(this, scheme)
        }))
        extensionContext.subscriptions.push(commands.registerCommand(SideTreeItem.RebuildEmbeddedBuild, async () => {
            const scheme = await this.getSelectedSchemeOrChoose({ release: false })
            if (scheme) await rebuildCommand(this, scheme)
        }))
        extensionContext.subscriptions.push(commands.registerCommand(SideTreeItem.CleanEmbeddedBuild, async () => {
            const scheme = await this.getSelectedSchemeOrChoose({ release: false })
            if (scheme) await cleanBuildCommand(this, scheme)
        }))
    }

    debugSchemeElement() {
        const scheme = EmbeddedStreamConfig.selectedScheme()
        let details = ''
        if (scheme) {
            details = `${scheme.chip}`
        }
        return new Dependency({
            id: SideTreeItem.DebugTarget,
            label: scheme?.title ?? 'Scheme',
            version: details,
            tooltip: `${scheme ? scheme.buildConfiguration == SchemeBuildConfiguration.Debug ? 'Debug ' : 'Release ' : ''}Scheme for Build and Flash actions`,
            icon: scheme ? scheme.buildConfiguration == SchemeBuildConfiguration.Debug ? 'target::charts.orange' : 'target::charts.green' : 'target'
        })
    }
    flashElement = () => new Dependency({
        id: SideTreeItem.DeviceFlash,
        label: 'Flash',
        version: ``,
        tooltip: 'Flash the firmware',
        icon: isFlashing ? 'sync~spin::charts.yellow' : 'symbol-event'
    })
    simulatorElement = () => new Dependency({
        id: SideTreeItem.DeviceSimulator,
        label: 'Simulator',
        version: ``,
        tooltip: 'Open simulator',
        icon: 'device-mobile'
    })

    async flash() {
        const scheme = await this.getSelectedSchemeOrChoose({ release: false })
        if (!scheme) return
        if (!this.isDebugBuilt(scheme)) {
            switch (await window.showInformationMessage(
                `Please build the firmware first, and then hit "Flash" again.`,
                'Build'
            )) {
                case 'Build':
                    await buildCommand(this, scheme)
                    break
                default: break
            }
        } else {
            await flashCommand(this, scheme)
        }
    }

    selectedScheme(): Scheme | undefined {
        return EmbeddedStreamConfig.selectedScheme()
    }

    openSimulator() {
        commands.executeCommand(`wokwi-vscode.start`)
    }

    onDidRenameFiles(event: FileRenameEvent) {
        super.onDidRenameFiles(event)

    }

    onDidDeleteFiles(event: FileDeleteEvent) {
        super.onDidDeleteFiles(event)

    }
        
    async onDidSaveTextDocument(document: TextDocument): Promise<boolean> {
		if (await super.onDidSaveTextDocument(document)) return true
		if (!isInContainer) return false

        return false
    }
        
    // MARK: Global Keybinding

    async globalKeyRun() {
        await this.flash()
    }
    
    // MARK: Scheme

    async chooseScheme(options: {
        release: boolean,
        abortHandler?: AbortHandler
    }): Promise<Scheme | undefined> {
        const scheme = await chooseScheme(this, {
            release: options.release,
            abortHandler: options.abortHandler
        })
        if (!scheme) return undefined
        EmbeddedStreamConfig.transaction(x => {
            x.setSelectedScheme(scheme)
        })
        sidebarTreeView?.refresh()
        this.offerFirstBuildForAutocompleteIfNeeded(scheme)
        return scheme
    }
    
    async getSelectedSchemeOrChoose(options: {
        release: boolean,
        abortHandler?: AbortHandler
    }): Promise<Scheme | undefined> {
        const selectedScheme = EmbeddedStreamConfig.selectedScheme()
        if (selectedScheme) return selectedScheme
        return await chooseScheme(this, {
            release: options.release,
            abortHandler: options.abortHandler
        })
    }

    // MARK: Building

    private isAwaitingBuild: boolean = false

    async buildDebug() {
		await super.buildDebug()
        const scheme = await this.getSelectedSchemeOrChoose({ release: false })
        if (!scheme) return
        await buildCommand(this, scheme)
    }

    async buildRelease(successCallback?: any) {
        await super.buildRelease()
        print('stream.buildRelease not implemented', LogLevel.Detailed)
    }
    
    // MARK: Side Bar Tree View Items
    
    async defaultDebugActionItems(): Promise<Dependency[]> {
        let items: Dependency[] = []
        items.push(this.debugSchemeElement())
        return [
            ...items,
            new Dependency({
                id: SideTreeItem.BuildDebug,
                tooltip: 'Cmd+B or Ctrl+B',
                label: isBuildingDebug || this.isAnyHotBuilding() ? this.isAnyHotBuilding() ? 'Hot Rebuilding' : 'Building' : 'Build',
                icon: isBuildingDebug || this.isAnyHotBuilding() ? this.isAnyHotBuilding() ? 'sync~spin::charts.orange' : 'sync~spin::charts.green' : sidebarTreeView!.fileIcon('hammer')
            })
        ]
    }

    async debugActionItems(): Promise<Dependency[]> { return [] }
    async debugOptionItems(): Promise<Dependency[]> {
        let items: Dependency[] = []
        // if (this.branch !== EmbeddedBranch.ESP32) {
        //     items.push(new Dependency({
        //         id: SideTreeItem.HotRebuild,
        //         label: 'Hot rebuild',
        //         version: isHotRebuildEnabled ? 'Enabled' : 'Disabled',
        //         icon: isHotRebuildEnabled ? 'pass::charts.green' : 'circle-large-outline'
        //     }))
        // }
        return items
    }
    async deviceItems(): Promise<Dependency[]> {
        let items: Dependency[] = []
        items.push(this.flashElement())
        if (this.hasWokwiFile()) {
            items.push(this.simulatorElement())
        }
        return items
    }
    async releaseItems(): Promise<Dependency[]> { return [] }
    async projectItems(): Promise<Dependency[]> { return [] }
    async maintenanceItems(): Promise<Dependency[]> {
        let items: Dependency[] = []
        const scheme = this.selectedScheme()
        if (scheme) {
            if (scheme.preBuild !== undefined || scheme.build.system === EmbeddedBuildSystem.CMake) {
                items.push(new Dependency({
                    id: SideTreeItem.ConfigureEmbeddedBuild,
                    label: 'Configure Build',
                    icon: 'tools'
                }))
            }
            if (scheme.clean) {
                items.push(new Dependency({
                    id: SideTreeItem.RebuildEmbeddedBuild,
                    label: 'Rebuild',
                    icon: 'sync'
                }))
                items.push(new Dependency({
                    id: SideTreeItem.CleanEmbeddedBuild,
                    label: 'Clean Build',
                    icon: 'trash'
                }))
            }
        }
        if (this.hasSwiftPackage()) {
            items.push(new Dependency({
                id: SideTreeItem.ResolvePackages,
                label: isResolvingPackages ? 'Resolving Packages' : isResolvingPackages ? 'Resolved Packages' : 'Resolve Packages',
                icon: isResolvingPackages ? 'sync~spin::charts.yellow' : isResolvingPackages ? 'check::charts.green' : 'clone::charts.yellow'
            }))
            items.push(new Dependency({
                id: SideTreeItem.UpdatePackages,
                label: isUpdatingPackages ? 'Updating Packages' : isUpdatingPackages ? 'Updated Packages' : 'Update Packages',
                icon: isUpdatingPackages ? 'sync~spin::charts.yellow' : isUpdatingPackages ? 'check::charts.green' : 'package::charts.yellow'
            }))
        }
        return items
    }
    async settingsItems(): Promise<Dependency[]> { return [] }
    async isThereAnyRecommendation(): Promise<boolean> { return false }
    async recommendationsItems(): Promise<Dependency[]> { return await super.recommendationsItems() }
    async customItems(element: Dependency): Promise<Dependency[]> {
        if (element.id === SideTreeItem.Device) {
            return this.deviceItems()
        }
        return await super.customItems(element)
    }
}


// idf.py reconfigure
// idf.py add-dependency DEPENDENCY
// idf.py add-dependency example/cmp
// ESP Component Registry -> open website https://components.espressif.com