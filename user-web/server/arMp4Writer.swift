import AVFoundation
import CoreGraphics
import CoreVideo
import Foundation
import ImageIO

enum ReadStatus {
    case data(Data)
    case cleanEof
    case truncated
    case ioError(Int32)
}

struct StdinReader {
    private let fd: Int32 = STDIN_FILENO

    func readPacketHeader() -> ReadStatus {
        return readBytes(12, allowCleanEofAtStart: true)
    }

    func readPayload(_ count: Int) -> ReadStatus {
        return readBytes(count, allowCleanEofAtStart: false)
    }

    private func readBytes(_ count: Int, allowCleanEofAtStart: Bool) -> ReadStatus {
        var buffer = Data(count: count)
        var offset = 0
        while offset < count {
            let n = buffer.withUnsafeMutableBytes { rawPtr -> Int in
                guard let base = rawPtr.baseAddress else { return -1 }
                return Darwin.read(fd, base.advanced(by: offset), count - offset)
            }
            if n == 0 {
                if offset == 0 && allowCleanEofAtStart {
                    return .cleanEof
                }
                return .truncated
            }
            if n < 0 {
                if errno == EINTR { continue }
                return .ioError(errno)
            }
            offset += n
        }
        return .data(buffer)
    }
}

func writeErr(_ msg: String) {
    FileHandle.standardError.write(Data((msg + "\n").utf8))
}

guard CommandLine.arguments.count >= 2 else {
    writeErr("Usage: ar_mp4_writer <output.mp4>")
    exit(2)
}

let outputPath = CommandLine.arguments[1]
let outputUrl = URL(fileURLWithPath: outputPath)
try? FileManager.default.removeItem(at: outputUrl)

signal(SIGINT, SIG_IGN)

let colorSpace = CGColorSpaceCreateDeviceRGB()
let bitmapInfo = CGImageAlphaInfo.noneSkipFirst.rawValue
let reader = StdinReader()

var writer: AVAssetWriter? = nil
var writerInput: AVAssetWriterInput? = nil
var adaptor: AVAssetWriterInputPixelBufferAdaptor? = nil
var outWidth = 0
var outHeight = 0

var firstTsMs: Int64? = nil
var lastPtsMs: Int64 = -33
var packetsReceived = 0
var frameCount = 0
var streamFailed = false

func initializeWriter(width: Int, height: Int) -> Bool {
    let w = (width + 1) & ~1
    let h = (height + 1) & ~1
    guard w > 0, h > 0 else {
        writeErr("Invalid frame dimensions \(width)x\(height)")
        return false
    }
    do {
        let assetWriter = try AVAssetWriter(outputURL: outputUrl, fileType: .mp4)
        let compressionProps: [String: Any] = [
            AVVideoAverageBitRateKey: 2_800_000,
            AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
        ]
        let videoSettings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: w,
            AVVideoHeightKey: h,
            AVVideoCompressionPropertiesKey: compressionProps,
        ]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: videoSettings)
        input.expectsMediaDataInRealTime = true

        let sourcePixelAttrs: [String: Any] = [
            kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32ARGB),
            kCVPixelBufferWidthKey as String: w,
            kCVPixelBufferHeightKey as String: h,
            kCVPixelBufferCGImageCompatibilityKey as String: true,
            kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
        ]
        let pbAdaptor = AVAssetWriterInputPixelBufferAdaptor(
            assetWriterInput: input,
            sourcePixelBufferAttributes: sourcePixelAttrs
        )
        guard assetWriter.canAdd(input) else {
            writeErr("Cannot add H.264 writer input")
            return false
        }
        assetWriter.add(input)
        guard assetWriter.startWriting() else {
            writeErr("startWriting failed: \(assetWriter.error?.localizedDescription ?? "unknown")")
            return false
        }
        assetWriter.startSession(atSourceTime: .zero)
        writer = assetWriter
        writerInput = input
        adaptor = pbAdaptor
        outWidth = w
        outHeight = h
        return true
    } catch {
        writeErr("AVAssetWriter init error: \(error.localizedDescription)")
        return false
    }
}

loop: while true {
    let hdrData: Data
    switch reader.readPacketHeader() {
    case .cleanEof:
        break loop
    case .truncated:
        writeErr("Truncated 12-byte frame header on stdin")
        streamFailed = true
        break loop
    case let .ioError(errCode):
        writeErr("stdin header read error: \(String(cString: strerror(errCode)))")
        streamFailed = true
        break loop
    case let .data(d):
        hdrData = d
    }

    var tsMs: Int64 = 0
    for i in 0..<8 {
        tsMs = (tsMs << 8) | Int64(hdrData[i])
    }
    var jpegLen: UInt32 = 0
    for i in 8..<12 {
        jpegLen = (jpegLen << 8) | UInt32(hdrData[i])
    }

    guard jpegLen > 0, jpegLen <= 4 * 1024 * 1024 else {
        writeErr("Invalid JPEG frame length \(jpegLen)")
        streamFailed = true
        break loop
    }
    let jpegData: Data
    switch reader.readPayload(Int(jpegLen)) {
    case let .data(d):
        jpegData = d
    case .truncated, .cleanEof:
        writeErr("Truncated JPEG frame payload (expected \(jpegLen) bytes)")
        streamFailed = true
        break loop
    case let .ioError(errCode):
        writeErr("stdin payload read error: \(String(cString: strerror(errCode)))")
        streamFailed = true
        break loop
    }
    packetsReceived += 1

    var fatalFrameError = false
    autoreleasepool {
        guard let imgSrc = CGImageSourceCreateWithData(jpegData as CFData, nil),
              let cgImage = CGImageSourceCreateImageAtIndex(imgSrc, 0, nil) else {
            writeErr("Failed to decode incoming JPEG frame")
            fatalFrameError = true
            return
        }

        if writer == nil {
            if !initializeWriter(width: cgImage.width, height: cgImage.height) {
                fatalFrameError = true
                return
            }
        }

        guard let input = writerInput,
              let pbAdaptor = adaptor,
              let pool = pbAdaptor.pixelBufferPool else {
            writeErr("AVAssetWriter pixelBufferPool unavailable")
            fatalFrameError = true
            return
        }

        var pixelBufferOut: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixelBufferOut) == kCVReturnSuccess,
              let pixelBuffer = pixelBufferOut else {
            writeErr("CVPixelBufferPoolCreatePixelBuffer failed")
            fatalFrameError = true
            return
        }

        CVPixelBufferLockBaseAddress(pixelBuffer, [])
        let drewFrame: Bool
        if let baseAddr = CVPixelBufferGetBaseAddress(pixelBuffer),
           let ctx = CGContext(
               data: baseAddr,
               width: outWidth,
               height: outHeight,
               bitsPerComponent: 8,
               bytesPerRow: CVPixelBufferGetBytesPerRow(pixelBuffer),
               space: colorSpace,
               bitmapInfo: bitmapInfo
           ) {
            ctx.setFillColor(red: 0, green: 0, blue: 0, alpha: 1)
            ctx.fill(CGRect(x: 0, y: 0, width: outWidth, height: outHeight))
            let imgW = CGFloat(cgImage.width)
            let imgH = CGFloat(cgImage.height)
            let scale = min(CGFloat(outWidth) / imgW, CGFloat(outHeight) / imgH)
            let drawW = imgW * scale
            let drawH = imgH * scale
            let drawRect = CGRect(
                x: (CGFloat(outWidth) - drawW) * 0.5,
                y: (CGFloat(outHeight) - drawH) * 0.5,
                width: drawW,
                height: drawH
            )
            ctx.interpolationQuality = .medium
            ctx.draw(cgImage, in: drawRect)
            drewFrame = true
        } else {
            drewFrame = false
        }
        CVPixelBufferUnlockBaseAddress(pixelBuffer, [])
        guard drewFrame else {
            writeErr("Failed to draw frame into CVPixelBuffer CGContext")
            fatalFrameError = true
            return
        }

        let baseTs: Int64
        if let f = firstTsMs {
            baseTs = f
        } else {
            firstTsMs = tsMs
            baseTs = tsMs
        }
        let rawPtsMs = max(0, tsMs - baseTs)
        let ptsMs = frameCount == 0 ? 0 : max(lastPtsMs + 16, rawPtsMs)

        var spins = 0
        while !input.isReadyForMoreMediaData && writer?.status == .writing && spins < 50 {
            usleep(4000)
            spins += 1
        }
        if writer?.status == .failed {
            writeErr("AVAssetWriter failed while waiting for input readiness: \(writer?.error?.localizedDescription ?? "unknown")")
            fatalFrameError = true
            return
        }
        guard input.isReadyForMoreMediaData else {
            writeErr("AVAssetWriterInput backpressure timeout")
            return
        }
        let pts = CMTime(value: ptsMs, timescale: 1000)
        if pbAdaptor.append(pixelBuffer, withPresentationTime: pts) {
            lastPtsMs = ptsMs
            frameCount += 1
        } else {
            writeErr("AVAssetWriter adaptor.append failed: \(writer?.error?.localizedDescription ?? "unknown")")
            fatalFrameError = true
        }
    }

    if fatalFrameError {
        streamFailed = true
        break loop
    }
}

if let activeWriter = writer, let activeInput = writerInput {
    if streamFailed || frameCount == 0 || activeWriter.status != .writing {
        if activeWriter.status == .writing {
            activeWriter.cancelWriting()
        }
        try? FileManager.default.removeItem(at: outputUrl)
        if !streamFailed {
            let reason = activeWriter.error?.localizedDescription ?? "status=\(activeWriter.status.rawValue) frames=\(frameCount)"
            writeErr("MP4 writer aborted before completion: \(reason)")
        }
        exit(1)
    }

    activeWriter.endSession(atSourceTime: CMTime(value: lastPtsMs + 165, timescale: 1000))
    activeInput.markAsFinished()
    let sema = DispatchSemaphore(value: 0)
    activeWriter.finishWriting {
        sema.signal()
    }
    sema.wait()

    if activeWriter.status != .completed {
        try? FileManager.default.removeItem(at: outputUrl)
        let reason = activeWriter.error?.localizedDescription ?? "status=\(activeWriter.status.rawValue)"
        writeErr("finishWriting failed: \(reason)")
        exit(1)
    }
} else {
    try? FileManager.default.removeItem(at: outputUrl)
    if streamFailed {
        exit(1)
    }
    if packetsReceived > 0 {
        writeErr("MP4 writer exited without encoding any frames")
        exit(1)
    }
}
