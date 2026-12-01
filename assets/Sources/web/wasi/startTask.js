import { SwiftRuntime } from 'javascript-kit-swift'

const swift = new SwiftRuntime()

export const startWasiTask = async (wasi, target, isService) => {
    const fetchPromise = fetch(`/${target}.wasm`)

    // Fetch our Wasm File
    const response = await fetchPromise

    const reader = response.body.getReader()

    // Step 2: get total length
    const headResponse = await fetch(`/${target}.wasm`, {
        method: 'HEAD',
        headers: { 'Accept-Encoding': 'identity' }
    })
    const contentLength = headResponse.headers.get('Content-Length')

    if (!isService) {
        if (response.status == 304) {
            new Event('WASMLoadedFromCache')
        } else if (response.status == 200) {
            if (contentLength > 0) {
                document.dispatchEvent(new Event('WASMLoadingStarted'))
                document.dispatchEvent(new CustomEvent('WASMLoadingProgress', { detail: 0 }))
            } else {
                document.dispatchEvent(new Event('WASMLoadingStartedWithoutProgress'))
            }
        } else {
            document.dispatchEvent(new Event('WASMLoadingError'))
        }
    }
    // Step 3: read the data
    let receivedLength = 0
    let chunks = []
    while(true) {
        const {done, value} = await reader.read()
        if (done) break
        chunks.push(value)
        receivedLength += value.length
        if (!isService) {
            if (contentLength > 0) {
                document.dispatchEvent(new CustomEvent('WASMLoadingProgress', { detail: Math.trunc(receivedLength / (contentLength / 100)) }))
            }
        }
    }

    // Step 4: concatenate chunks into single Uint8Array
    let chunksAll = new Uint8Array(receivedLength)
    let position = 0
    for (let chunk of chunks) {
        chunksAll.set(chunk, position)
        position += chunk.length
    }

    // Instantiate the WebAssembly file
    const wasmBytes = chunksAll.buffer
    
    const patchWASI = function (wasiObject) {
        // PATCH: @wasmer-js/wasi@0.x forgets to call `refreshMemory` in `clock_res_get`,
        // which writes its result to memory view. Without the refresh the memory view,
        // it accesses a detached array buffer if the memory is grown by malloc.
        // But they wasmer team discarded the 0.x codebase at all and replaced it with
        // a new implementation written in Rust. The new version 1.x is really unstable
        // and not production-ready as far as katei investigated in Apr 2022.
        // So override the broken implementation of `clock_res_get` here instead of
        // fixing the wasi polyfill.
        // Reference: https://github.com/wasmerio/wasmer-js/blob/55fa8c17c56348c312a8bd23c69054b1aa633891/packages/wasi/src/index.ts#L557
        const original_clock_res_get = wasiObject.wasiImport["clock_res_get"]
        
        wasiObject.wasiImport["clock_res_get"] = (clockId, resolution) => {
            wasiObject.refreshMemory()
            return original_clock_res_get(clockId, resolution)
        }
        return wasiObject.wasiImport
    }
    
    var wasmImports = {}
    wasmImports.wasi_snapshot_preview1 = patchWASI(wasi)
    wasmImports.javascript_kit = swift.wasmImports
    wasmImports.__stack_sanitizer = {
        report_stack_overflow: () => {
            throw new Error("Detected stack buffer overflow.")
        }
    }

    // JavaScriptKit 0.64 (swiftwasm/JavaScriptKit @ 0628da70ac182ec34adfa8731195c9c5a82ef83a,
    // Plugins/PackageToJS/Templates/instantiate.js) requires the `bjs` import namespace to
    // exist even for packages without BridgeJS-generated code, so the module can instantiate.
    // Every stub is fail-closed: if real BridgeJS-generated code ever calls one of them,
    // it throws the exact upstream error instead of silently no-op'ing.
    const unexpectedBjsCall = () => {
        throw new Error("Unexpected call to BridgeJS function")
    }
    wasmImports.bjs = {
        swift_js_return_string: unexpectedBjsCall,
        swift_js_init_memory: unexpectedBjsCall,
        swift_js_make_js_string: unexpectedBjsCall,
        swift_js_init_memory_with_result: unexpectedBjsCall,
        swift_js_throw: unexpectedBjsCall,
        swift_js_retain: unexpectedBjsCall,
        swift_js_release: unexpectedBjsCall,
        swift_js_push_i32: unexpectedBjsCall,
        swift_js_push_f32: unexpectedBjsCall,
        swift_js_push_f64: unexpectedBjsCall,
        swift_js_push_string: unexpectedBjsCall,
        swift_js_pop_i32: unexpectedBjsCall,
        swift_js_pop_f32: unexpectedBjsCall,
        swift_js_pop_f64: unexpectedBjsCall,
        swift_js_return_optional_bool: unexpectedBjsCall,
        swift_js_return_optional_int: unexpectedBjsCall,
        swift_js_return_optional_string: unexpectedBjsCall,
        swift_js_return_optional_double: unexpectedBjsCall,
        swift_js_return_optional_float: unexpectedBjsCall,
        swift_js_return_optional_heap_object: unexpectedBjsCall,
        swift_js_return_optional_object: unexpectedBjsCall,
        swift_js_get_optional_int_presence: unexpectedBjsCall,
        swift_js_get_optional_int_value: unexpectedBjsCall,
        swift_js_get_optional_string: unexpectedBjsCall,
        swift_js_get_optional_float_presence: unexpectedBjsCall,
        swift_js_get_optional_float_value: unexpectedBjsCall,
        swift_js_get_optional_double_presence: unexpectedBjsCall,
        swift_js_get_optional_double_value: unexpectedBjsCall,
        swift_js_get_optional_heap_object_pointer: unexpectedBjsCall,
        swift_js_push_pointer: unexpectedBjsCall,
        swift_js_pop_pointer: unexpectedBjsCall,
        swift_js_push_i64: unexpectedBjsCall,
        swift_js_pop_i64: unexpectedBjsCall,
        swift_js_closure_unregister: unexpectedBjsCall,
        swift_js_push_typed_array: unexpectedBjsCall,
        swift_js_make_promise: unexpectedBjsCall,
        bjs_core_register_type_handles: unexpectedBjsCall
    }

    const module = await WebAssembly.instantiate(wasmBytes, wasmImports)

    // Node support
    const instance = "instance" in module ? module.instance : module
    
    if (swift && instance.exports.swjs_library_version) {
        swift.setInstance(instance)
    }
    
    // Start the WebAssembly WASI instance
    wasi.start(instance)
    
    // Initialize and start Reactor
    if (instance.exports._initialize) {
        instance.exports._initialize()
        if (instance.exports.__main_argc_argv) {
            instance.exports.__main_argc_argv()
        } else {
            instance.exports.main()
        }
    }
}