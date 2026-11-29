// Downscales an image with ImageIO, which decodes JPEGs at reduced size
// instead of holding a 40,000px scan in memory.
//   thumb <src> <max px>:<dst> [<max px>:<dst> ...]
// Prints the source's width and height. Each output is a JPEG no larger than
// its max px on the long side (never upscaled).
import Foundation
import ImageIO
import UniformTypeIdentifiers

let args = CommandLine.arguments
guard args.count >= 3, let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: args[1]) as CFURL, nil),
      let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [CFString: Any],
      let w = props[kCGImagePropertyPixelWidth] as? Int, let h = props[kCGImagePropertyPixelHeight] as? Int
else { FileHandle.standardError.write("cannot read \(args.count > 1 ? args[1] : "")\n".data(using: .utf8)!); exit(1) }
print(w, h)
for spec in args.dropFirst(2) {
  let parts = spec.split(separator: ":", maxSplits: 1).map(String.init)
  guard parts.count == 2, let max = Int(parts[0]) else { continue }
  let opts: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceThumbnailMaxPixelSize: min(max, Swift.max(w, h)),
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceShouldCacheImmediately: false,
  ]
  guard let img = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary),
        let dst = CGImageDestinationCreateWithURL(URL(fileURLWithPath: parts[1]) as CFURL, UTType.jpeg.identifier as CFString, 1, nil)
  else { FileHandle.standardError.write("failed \(spec)\n".data(using: .utf8)!); exit(2) }
  CGImageDestinationAddImage(dst, img, [kCGImageDestinationLossyCompressionQuality: 0.86] as CFDictionary)
  if !CGImageDestinationFinalize(dst) { exit(3) }
}
