from pathlib import Path
import tempfile
import unittest
from pdi.io import read_json
from pdi.video import process_video, run


class VideoQC(unittest.TestCase):
    def test_black_video_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp).resolve()
            source = root / "black.mp4"
            run(["ffmpeg", "-v", "error", "-nostdin", "-n", "-f", "lavfi", "-i",
                 "color=black:size=320x180:rate=30:duration=1", "-c:v", "libx264", str(source)])
            dest = root / "output"
            dest.mkdir()
            config = read_json(Path(__file__).resolve().parents[1] / "configs/quality.json")
            _, media, quality, evidence = process_video(source, dest, root, config)
            self.assertFalse(quality["accepted"])
            self.assertIn("mostly_dark_samples", quality["rejection_reasons"])
            self.assertEqual(media["source_frame_count"], 30)
            self.assertEqual(len(evidence), 12)


if __name__ == "__main__":
    unittest.main()
