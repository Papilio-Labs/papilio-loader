"""Tests for reading Gowin .fs bitstreams (run with pytest or python)."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from papilio_loader_mcp.file_detector import detect_binary_type
from papilio_loader_mcp.gowin_fs import (
    is_gowin_fs_text,
    normalize_fpga_image,
    parse_gowin_fs,
    read_fpga_image,
)

SAMPLE_BIN = Path(__file__).parent / "fpga_gateware_hdmi_test.bin"


def to_fs(data: bytes, bytes_per_line: int = 4, line_end: str = "\n") -> bytes:
    """Write data the way Gowin writes a .fs: comment header, then bit lines."""
    lines = [
        "//Copyright (C)2014-2025 Gowin Semiconductor Corporation.",
        "//Part Number: GW2A-LV18PG256C8/I7",
        "//Device: GW2A-18C",
        "//Created Time: Thu Dec 18 09:00:00 2026",
    ]
    for i in range(0, len(data), bytes_per_line):
        lines.append("".join(f"{b:08b}" for b in data[i:i + bytes_per_line]))
    return (line_end.join(lines) + line_end).encode()


def test_fs_packs_to_the_same_bytes_as_bin():
    data = SAMPLE_BIN.read_bytes()
    fs = to_fs(data, bytes_per_line=232)
    assert is_gowin_fs_text(fs)
    assert parse_gowin_fs(fs) == data
    assert detect_binary_type(fs)["type"] == "fpga"


def test_crlf_bom_and_blank_lines():
    data = bytes([0xFF] * 22 + [0xA5, 0xC3, 1, 2, 3, 4])
    fs = b"\xef\xbb\xbf" + to_fs(data, line_end="\r\n") + b"\r\n\r\n"
    assert parse_gowin_fs(fs) == data


def test_bin_passes_through_unchanged():
    data = SAMPLE_BIN.read_bytes()
    assert not is_gowin_fs_text(data)
    assert normalize_fpga_image(data) is data


def test_rejects_bad_characters_and_partial_bytes():
    for bad, words in ((b"//c\n0101\n01x1\n", "Line 3"), (b"0101\n", "4 bits"), (b"//only a header\n", "no bitstream")):
        try:
            parse_gowin_fs(bad)
        except ValueError as e:
            assert words in str(e)
        else:
            raise AssertionError(f"{bad!r} should be rejected")



def test_detector_classifies_the_packed_bytes():
    esp32 = bytes([0xE9]) + bytes(range(63))
    assert detect_binary_type(to_fs(esp32))["type"] == "esp32"
    assert detect_binary_type(b"//header\n0101\n01x1\n" + b"0" * 64)["type"] == "unknown"


def test_fs_named_file_is_always_parsed(tmp_path=None):
    import tempfile
    folder = Path(tmp_path or tempfile.mkdtemp())
    bad = folder / "bad.fs"
    bad.write_bytes(b"x1111111\n" * 8)
    try:
        read_fpga_image(bad)
    except ValueError as e:
        assert "Line 1" in str(e)
    else:
        raise AssertionError("a malformed .fs should be rejected")
    good = folder / "good.bin"
    good.write_bytes(SAMPLE_BIN.read_bytes())
    assert read_fpga_image(good) == SAMPLE_BIN.read_bytes()


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
