import AVFoundation
import CoreGraphics
import Foundation
import ImageIO
import VideoToolbox

struct ExportError: Error, CustomStringConvertible {
    let description: String
    init(_ message: String) { description = message }
}

let width = 1080, height = 1440
let outputRect = CGRect(x: 0, y: 0, width: width, height: height)
let hudRect = CGRect(x: 90, y: 120, width: 900, height: 1200)
let rgb = CGColorSpace(name: CGColorSpace.sRGB)!

// The HUD uses #40ff5e on black. Its green channel gives the overlay opacity.
func greenOverlay(_ image: CGImage) throws -> CGImage {
    let w = image.width, h = image.height
    guard let canvas = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8,
                                 bytesPerRow: w * 4, space: rgb,
                                 bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
          let data = canvas.data else { throw ExportError("Invalid HUD layer") }
    canvas.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
    let pixels = data.assumingMemoryBound(to: UInt8.self)
    for i in stride(from: 0, to: w * h * 4, by: 4) {
        let a = Int(pixels[i+1])
        pixels[i] = UInt8(a * 64 / 255)
        pixels[i+2] = UInt8(a * 94 / 255)
        pixels[i+3] = UInt8(a)
    }
    guard let result = canvas.makeImage() else { throw ExportError("Cannot render HUD") }
    return result
}

final class Movie {
    let writer: AVAssetWriter
    let input: AVAssetWriterInput
    let adaptor: AVAssetWriterInputPixelBufferAdaptor
    var lastMs: Int64 = -1

    init(output: URL) throws {
        writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
        input = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width, AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: [
                AVVideoAverageBitRateKey: 12_000_000,
                AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel
            ]
        ])
        adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA),
            kCVPixelBufferWidthKey as String: width, kCVPixelBufferHeightKey as String: height,
            kCVPixelBufferCGBitmapContextCompatibilityKey as String: true
        ])
        guard writer.canAdd(input) else { throw ExportError("H.264 unavailable") }
        writer.add(input)
        guard writer.startWriting() else { throw writer.error ?? ExportError("Cannot start writer") }
        writer.startSession(atSourceTime: .zero)
    }

    func append(_ image: CGImage?, angle: CGFloat = 0, overlay: CGImage, at ms: Int64) throws {
        guard ms > lastMs else { throw ExportError("Frame times are not increasing") }
        while !input.isReadyForMoreMediaData && writer.status == .writing { usleep(2000) }
        guard writer.status == .writing, let pool = adaptor.pixelBufferPool else {
            throw writer.error ?? ExportError("Writer unavailable")
        }
        var output: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &output) == kCVReturnSuccess,
              let buffer = output else { throw ExportError("Cannot allocate pixel buffer") }
        CVPixelBufferLockBaseAddress(buffer, [])
        do {
            defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
            guard let ctx = CGContext(data: CVPixelBufferGetBaseAddress(buffer),
                    width: width, height: height, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
                    space: rgb, bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue)
            else { throw ExportError("Cannot draw video frame") }
            if let image {
                ctx.saveGState()
                ctx.translateBy(x: outputRect.midX, y: outputRect.midY)
                ctx.rotate(by: angle)
                let w = CGFloat(image.width), h = CGFloat(image.height)
                let portraitTurn = abs(sin(angle)) > 0.5
                let scale = max(outputRect.width / (portraitTurn ? h : w), outputRect.height / (portraitTurn ? w : h))
                ctx.scaleBy(x: scale, y: scale)
                ctx.interpolationQuality = .high
                ctx.draw(image, in: CGRect(x: -w / 2, y: -h / 2, width: w, height: h))
                ctx.restoreGState()

                ctx.setFillColor(gray: 0, alpha: 0.32)
                ctx.fill(hudRect)
                ctx.setShadow(offset: .zero, blur: 4, color: CGColor(gray: 0, alpha: 0.95))
            } else {
                ctx.setFillColor(gray: 0, alpha: 1)
                ctx.fill(outputRect)
            }
            ctx.draw(overlay, in: hudRect)
        }
        guard adaptor.append(buffer, withPresentationTime: CMTime(value: ms, timescale: 1000)) else {
            throw writer.error ?? ExportError("Cannot append frame")
        }
        lastMs = ms
    }

    func finish(at endMs: Int64) throws {
        writer.endSession(atSourceTime: CMTime(value: endMs, timescale: 1000))
        input.markAsFinished()
        let done = DispatchSemaphore(value: 0)
        writer.finishWriting { done.signal() }
        done.wait()
        guard writer.status == .completed else { throw writer.error ?? ExportError("Cannot seal MP4") }
    }
}

// Big-endian glasses clock (ms), x, y, signed byte count, payload.
// Positive counts are PNGs. Negative counts are standalone AAC/M4A cues.
struct SoundCue {
    let ms: Int64
    let clip: Data
}

// Full frames on state changes, small lossless patches for moving HUD elements.
final class HudTimeline {
    let data: Data
    let startMs: Int64
    let layer: CGContext
    var offset = 0
    var lastTime: Int64 = -1
    var current: CGImage?
    var sounds: [SoundCue] = []

    init(folder: URL) throws {
        data = try Data(contentsOf: folder.appendingPathComponent("hud.bin"), options: .mappedIfSafe)
        let start = try String(contentsOf: folder.appendingPathComponent("startMs"), encoding: .utf8)
        guard let time = Int64(start), time > 0, !data.isEmpty,
              let surface = CGContext(data: nil, width: 900, height: 1200,
                   bitsPerComponent: 8, bytesPerRow: 3600, space: rgb,
                   bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { throw ExportError("Invalid demo clock or layer") }
        startMs = time
        layer = surface
        layer.setBlendMode(.copy)
    }

    func image(at time: Int64) throws -> CGImage {
        var changed = false
        while offset < data.count {
            guard data.count - offset >= 20 else { throw ExportError("Truncated HUD header") }
            let t = data.withUnsafeBytes {
                Int64(bigEndian: $0.loadUnaligned(fromByteOffset: offset, as: Int64.self))
            }
            guard t >= lastTime else { throw ExportError("HUD timestamps reversed") }
            if t > startMs + time && (current != nil || changed) { break }
            func number(_ i: Int) -> Int {
                data.withUnsafeBytes {
                    Int(UInt32(bigEndian: $0.loadUnaligned(fromByteOffset: offset+i, as: UInt32.self)))
                }
            }
            let x = number(8), y = number(12), length = Int(Int32(truncatingIfNeeded: number(16)))
            offset += 20
            if length < 0 {
                guard -length <= data.count - offset else { throw ExportError("Truncated audio cue") }
                sounds.append(SoundCue(ms: t - startMs, clip: data.subdata(in: offset..<(offset - length))))
                offset -= length
                continue
            }
            guard length > 0, length <= data.count - offset,
                  let src = CGImageSourceCreateWithData(data.subdata(in: offset..<offset+length) as CFData, nil),
                  let info = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
                  let w = info[kCGImagePropertyPixelWidth] as? Int, let h = info[kCGImagePropertyPixelHeight] as? Int,
                  w+x <= 900, h+y <= 1200, lastTime >= 0 || (w == 900 && h == 1200),
                  let patch = CGImageSourceCreateImageAtIndex(src, 0, nil)
            else { throw ExportError("Invalid HUD image") }
            let rect = CGRect(x: x, y: 1200 - y - h, width: w, height: h)
            layer.draw(try greenOverlay(patch), in: rect)
            lastTime = t
            offset += length
            changed = true
        }
        if changed { current = layer.makeImage() }
        guard let output = current else { throw ExportError("Missing HUD") }
        return output
    }
}

// Render silence between cues into one AAC track so players never skip the gaps.
func soundtrack(_ cues: [SoundCue], in temp: URL, duration: CMTime) async throws -> AVURLAsset? {
    let mix = AVMutableComposition()
    guard let audio = mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)
    else { throw ExportError("Cannot create sound track") }
    for (index, cue) in cues.enumerated() {
        let file = temp.appendingPathComponent("\(index).m4a")
        try cue.clip.write(to: file)
        let asset = AVURLAsset(url: file)
        guard let track = try await asset.loadTracks(withMediaType: .audio).first
        else { throw ExportError("Missing cue audio") }
        let start = CMTime(value: cue.ms, timescale: 1000)
        let next = index+1 < cues.count ? CMTime(value: cues[index+1].ms, timescale: 1000) : duration
        let stop = min(duration, next, start + (try await asset.load(.duration)))
        let at = max(.zero, start)
        if stop > at {
            try audio.insertTimeRange(CMTimeRange(start: at - start, duration: stop - at), of: track, at: at)
        }
    }
    // A cue can finish before the first camera keyframe arrives.
    if mix.duration == .zero { return nil }
    let output = temp.appendingPathComponent("effects.m4a")
    guard let session = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetAppleM4A)
    else { throw ExportError("Cannot encode sound track") }
    session.outputURL = output
    session.outputFileType = .m4a
    await session.export()
    guard session.status == .completed else { throw session.error ?? ExportError("Sound mix failed") }
    return AVURLAsset(url: output)
}

// Remux both recordings without re-encoding any camera frames.
func addSounds(_ effects: AVURLAsset, to video: URL) async throws {
    let source = AVURLAsset(url: video)
    let duration = try await source.load(.duration)
    let mix = AVMutableComposition()
    try await mix.insertTimeRange(CMTimeRange(start: .zero, duration: duration), of: source, at: .zero)
    guard let audio = mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid),
          let track = try await effects.loadTracks(withMediaType: .audio).first
    else { throw ExportError("Missing sound track") }
    let length = min(duration, try await effects.load(.duration))
    try audio.insertTimeRange(CMTimeRange(start: .zero, duration: length), of: track, at: .zero)
    let output = video.deletingLastPathComponent().appendingPathComponent("mix.mp4")
    guard let session = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetPassthrough)
    else { throw ExportError("Cannot create sound export") }
    session.outputURL = output
    session.outputFileType = .mp4
    await session.export()
    guard session.status == .completed else { throw session.error ?? ExportError("Sound export failed") }
    _ = try FileManager.default.replaceItemAt(video, withItemAt: output)
}

func export(folder: URL, output: URL) async throws {
    let timeline = try HudTimeline(folder: folder)
    let asset = AVURLAsset(url: folder.appendingPathComponent("camera.mp4"))
    guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw ExportError("No camera video track") }
    let tr = try await track.load(.preferredTransform)
    let angle = -atan2(tr.b, tr.a)
    let reader = try AVAssetReader(asset: asset)
    let source = AVAssetReaderTrackOutput(track: track, outputSettings: [
        kCVPixelBufferPixelFormatTypeKey as String: Int(kCVPixelFormatType_32BGRA)
    ])
    source.alwaysCopiesSampleData = false
    reader.add(source)
    guard reader.startReading() else { throw ExportError("Cannot open camera clip") }
    let files = FileManager.default
    let work = folder.appendingPathComponent(UUID().uuidString)
    try files.createDirectory(at: work, withIntermediateDirectories: false)
    defer { try? files.removeItem(at: work) }
    let composite = work.appendingPathComponent("composite.mp4")
    let hud = work.appendingPathComponent("hud.mp4")
    let movie = try Movie(output: composite)
    let hudMovie = try Movie(output: hud)
    var first: Int64?
    var count = 0
    while let sample = source.copyNextSampleBuffer() {
        let timestamp = Int64((CMSampleBufferGetPresentationTimeStamp(sample).seconds * 1000).rounded())
        if first == nil { first = timestamp }
        let time = timestamp - first!
        try autoreleasepool {
            var image: CGImage?
            guard let buffer = CMSampleBufferGetImageBuffer(sample),
                  VTCreateCGImageFromCVPixelBuffer(buffer, options: nil, imageOut: &image) == noErr,
                  let pixels = image else { throw ExportError("Cannot read camera frame") }
            let hud = try timeline.image(at: time)
            try movie.append(pixels, angle: angle, overlay: hud, at: time)
            try hudMovie.append(nil, overlay: hud, at: time)
        }
        count += 1
    }
    guard reader.status == .completed, count > 0 else {
        throw reader.error ?? ExportError("Incomplete camera recording")
    }
    let duration = try await asset.load(.duration)
    let end = max(movie.lastMs + 1, Int64((duration.seconds * 1000).rounded()))
    try movie.finish(at: end)
    try hudMovie.finish(at: end)
    let length = CMTime(value: end, timescale: 1000)
    if !timeline.sounds.isEmpty, let effects = try await soundtrack(timeline.sounds, in: work, duration: length) {
        try await addSounds(effects, to: composite)
        try await addSounds(effects, to: hud)
    }
    let hudDestination = folder.appendingPathComponent("hud.mp4")
    if files.fileExists(atPath: hudDestination.path) {
        _ = try files.replaceItemAt(hudDestination, withItemAt: hud)
    } else {
        try files.moveItem(at: hud, to: hudDestination)
    }
    try files.moveItem(at: composite, to: output)
    print("Exported \(count) original frames at their camera timestamps")
}

do {
    guard CommandLine.arguments.count == 3 else { throw ExportError("Expected frame directory and output path") }
    try await export(folder: URL(fileURLWithPath: CommandLine.arguments[1]),
               output: URL(fileURLWithPath: CommandLine.arguments[2]))
} catch {
    FileHandle.standardError.write(Data("AR export failed: \(error)\n".utf8))
    exit(1)
}
