"""Read Gowin ".fs" bitstreams.

A Gowin .fs file is ASCII text: "//" comment lines, then lines of '0' and '1'
characters, one character per bit. The board firmware only takes the packed
bytes (the same bytes as Gowin's "Binary File" .bin export), so a .fs is
packed 8 characters per byte, most significant bit first, before it is sent.
"""

from pathlib import Path

# Largest .fs we accept: a 2 MiB bitstream is 16 Mi characters plus line ends.
MAX_FS_TEXT_LENGTH = 0x200000 * 8 * 2


def is_gowin_fs_text(data: bytes) -> bool:
    """True when data looks like a .fs file rather than packed bytes."""
    text = data[3:] if data.startswith(b"\xef\xbb\xbf") else data
    text = text.lstrip(b" \t\r\n")
    if not text:
        return False
    if text.startswith(b"//"):
        return True
    return text[:1] in (b"0", b"1")


def parse_gowin_fs(data: bytes) -> bytes:
    """Pack a .fs file's bit characters into bytes, MSB first."""
    if len(data) > MAX_FS_TEXT_LENGTH:
        raise ValueError(f"The .fs file is too large ({len(data)} characters).")
    if data.startswith(b"\xef\xbb\xbf"):
        data = data[3:]
    bits = []
    for number, line in enumerate(data.split(b"\n"), start=1):
        line = line.strip(b" \t\r")
        if not line or line.startswith(b"//"):
            continue
        if line.strip(b"01 \t"):
            raise ValueError(
                f"Line {number} of the .fs file has a character other than 0 or 1, "
                "so it isn't a Gowin bitstream."
            )
        bits.append(line.replace(b" ", b"").replace(b"\t", b""))
    bit_text = b"".join(bits)
    if len(bit_text) % 8:
        raise ValueError(
            f"The .fs file has {len(bit_text)} bits, which isn't a whole number of bytes."
        )
    if not bit_text:
        raise ValueError("The .fs file has no bitstream data.")
    return int(bit_text, 2).to_bytes(len(bit_text) // 8, "big")


def normalize_fpga_image(data: bytes) -> bytes:
    """Return packed bitstream bytes: a .fs is converted, anything else is unchanged."""
    return parse_gowin_fs(data) if is_gowin_fs_text(data) else data


def read_fpga_image(path) -> bytes:
    """Read a .fs or .bin bitstream file and return the bytes to flash.

    A file named .fs is always parsed, so malformed text is rejected rather
    than flashed as raw ASCII. Other files are checked by their contents.
    """
    path = Path(path)
    data = path.read_bytes()
    if path.suffix.lower() == ".fs":
        return parse_gowin_fs(data)
    return normalize_fpga_image(data)
