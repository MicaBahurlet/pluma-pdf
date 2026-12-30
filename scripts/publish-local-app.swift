import Darwin
import Foundation

let arguments = CommandLine.arguments
guard arguments.count == 3 else { exit(64) }

// Unlike mv, this cannot replace an existing entry or move into an existing directory.
guard renamex_np(arguments[1], arguments[2], UInt32(RENAME_EXCL)) == 0 else {
    let error = errno
    if error != EEXIST {
        let message = "No se pudo mover la app al destino: \(String(cString: strerror(error)))\n"
        FileHandle.standardError.write(Data(message.utf8))
    }
    exit(EXIT_FAILURE)
}
