"""Pure-Python QR Code SVG generator (ISO/IEC 18004 Byte mode, ECC Level L/M)."""

import base64

# GF(256) with primitive polynomial 0x11D (285)
_EXP = [0] * 512
_LOG = [0] * 256
_x = 1
for _i in range(255):
    _EXP[_i] = _x
    _EXP[_i + 255] = _x
    _LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _EXP[_LOG[a] + _LOG[b]]


def _rs_generator(degree: int) -> list[int]:
    g = [1]
    for i in range(degree):
        # Multiply polynomial g by (x - alpha^i), i.e., [1, _EXP[i]]
        nxt = [0] * (len(g) + 1)
        for j, coef in enumerate(g):
            nxt[j] ^= coef
            nxt[j + 1] ^= _gf_mul(coef, _EXP[i])
        g = nxt
    return g


def _rs_remainder(data: list[int], ec_count: int) -> list[int]:
    gen = _rs_generator(ec_count)
    res = list(data) + [0] * ec_count
    for i in range(len(data)):
        factor = res[i]
        if factor != 0:
            for j in range(1, len(gen)):
                res[i + j] ^= _gf_mul(gen[j], factor)
    return res[len(data):]


# Alignment pattern center coordinates for versions 1..15
_ALIGNMENT_CENTERS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
    11: [6, 30, 54],
    12: [6, 32, 58],
    13: [6, 34, 62],
    14: [6, 26, 46, 66],
    15: [6, 26, 48, 70],
}

# ECC Level M tables for versions 1..15:
# (total_data_codewords, ec_per_block, g1_blocks, g1_data, g2_blocks, g2_data)
_ECC_M_TABLE = {
    1: (16, 10, 1, 16, 0, 0),
    2: (28, 16, 1, 28, 0, 0),
    3: (44, 26, 1, 44, 0, 0),
    4: (64, 18, 2, 32, 0, 0),
    5: (86, 24, 2, 43, 0, 0),
    6: (108, 16, 4, 27, 0, 0),
    7: (124, 18, 4, 31, 0, 0),
    8: (154, 22, 2, 38, 2, 39),
    9: (182, 22, 3, 36, 2, 37),
    10: (216, 26, 4, 43, 1, 44),
    11: (254, 30, 1, 50, 4, 51),
    12: (290, 22, 6, 36, 2, 37),
    13: (334, 22, 8, 37, 1, 38),
    14: (365, 24, 4, 40, 5, 41),
    15: (415, 24, 5, 41, 5, 42),
}

_REMAINDER_BITS = {
    1: 0, 2: 7, 3: 7, 4: 7, 5: 7, 6: 7, 7: 0, 8: 0,
    9: 0, 10: 0, 11: 0, 12: 0, 13: 0, 14: 3, 15: 3,
}


def _choose_version(data_len: int) -> int:
    for v in range(1, 16):
        total_cw = _ECC_M_TABLE[v][0]
        count_bits = 8 if v <= 9 else 16
        # 4 bits mode + count_bits + 8 * data_len <= total_cw * 8
        if 4 + count_bits + 8 * data_len <= total_cw * 8:
            return v
    raise ValueError("Payload too long for QR versions 1-15")


def _encode_data_codewords(payload_bytes: bytes, version: int) -> list[int]:
    total_cw = _ECC_M_TABLE[version][0]
    bits: list[int] = []

    def push(val: int, width: int) -> None:
        for b in range(width - 1, -1, -1):
            bits.append((val >> b) & 1)

    push(0b0100, 4)  # Byte mode
    count_bits = 8 if version <= 9 else 16
    push(len(payload_bytes), count_bits)
    for byte in payload_bytes:
        push(byte, 8)

    max_bits = total_cw * 8
    term_len = min(4, max_bits - len(bits))
    bits.extend([0] * term_len)
    while len(bits) % 8 != 0:
        bits.append(0)

    codewords = []
    for i in range(0, len(bits), 8):
        cw = 0
        for b in bits[i:i + 8]:
            cw = (cw << 1) | b
        codewords.append(cw)

    pad_bytes = (0xEC, 0x11)
    idx = 0
    while len(codewords) < total_cw:
        codewords.append(pad_bytes[idx % 2])
        idx += 1
    return codewords


def _interleave_blocks(codewords: list[int], version: int) -> list[int]:
    _, ec_len, g1_cnt, g1_len, g2_cnt, g2_len = _ECC_M_TABLE[version]
    data_blocks = []
    ec_blocks = []
    pos = 0
    for _ in range(g1_cnt):
        blk = codewords[pos:pos + g1_len]
        pos += g1_len
        data_blocks.append(blk)
        ec_blocks.append(_rs_remainder(blk, ec_len))
    for _ in range(g2_cnt):
        blk = codewords[pos:pos + g2_len]
        pos += g2_len
        data_blocks.append(blk)
        ec_blocks.append(_rs_remainder(blk, ec_len))

    result = []
    max_data_len = max(len(b) for b in data_blocks)
    for i in range(max_data_len):
        for blk in data_blocks:
            if i < len(blk):
                result.append(blk[i])
    for i in range(ec_len):
        for blk in ec_blocks:
            result.append(blk[i])
    return result


def _bch_format(ecc_bits: int, mask: int) -> int:
    data = (ecc_bits << 3) | mask
    rem = data << 10
    poly = 0b10100110111
    for i in range(14, 9, -1):
        if rem & (1 << i):
            rem ^= poly << (i - 10)
    return ((data << 10) | rem) ^ 0b101010000010010


def _bch_version(version: int) -> int:
    rem = version << 12
    poly = 0b1111100100101
    for i in range(17, 11, -1):
        if rem & (1 << i):
            rem ^= poly << (i - 12)
    return (version << 12) | rem


def _build_base_matrix(version: int) -> tuple[list[list[int | None]], list[list[bool]]]:
    size = 17 + 4 * version
    grid: list[list[int | None]] = [[None] * size for _ in range(size)]
    reserved: list[list[bool]] = [[False] * size for _ in range(size)]

    def set_fn(r: int, c: int, val: int) -> None:
        if 0 <= r < size and 0 <= c < size:
            grid[r][c] = val
            reserved[r][c] = True

    def place_finder(top: int, left: int) -> None:
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                r, c = top + dr, left + dc
                if not (0 <= r < size and 0 <= c < size):
                    continue
                if dr in (-1, 7) or dc in (-1, 7):
                    set_fn(r, c, 0)
                elif dr in (0, 6) or dc in (0, 6) or (2 <= dr <= 4 and 2 <= dc <= 4):
                    set_fn(r, c, 1)
                else:
                    set_fn(r, c, 0)

    place_finder(0, 0)
    place_finder(0, size - 7)
    place_finder(size - 7, 0)

    # Alignment patterns
    centers = _ALIGNMENT_CENTERS[version]
    for r_c in centers:
        for c_c in centers:
            if (r_c <= 8 and c_c <= 8) or (r_c <= 8 and c_c >= size - 9) or (r_c >= size - 9 and c_c <= 8):
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    val = 1 if (abs(dr) == 2 or abs(dc) == 2 or (dr == 0 and dc == 0)) else 0
                    set_fn(r_c + dr, c_c + dc, val)

    # Timing patterns
    for i in range(8, size - 8):
        bit = 1 if i % 2 == 0 else 0
        if not reserved[6][i]:
            set_fn(6, i, bit)
        if not reserved[i][6]:
            set_fn(i, 6, bit)

    # Dark module
    set_fn(4 * version + 9, 8, 1)

    # Reserve format info cells
    for i in range(9):
        if i != 6:
            reserved[8][i] = True
            reserved[i][8] = True
    for i in range(8):
        reserved[8][size - 1 - i] = True
        if i < 7:
            reserved[size - 1 - i][8] = True

    # Version info for v >= 7
    if version >= 7:
        v_bits = _bch_version(version)
        for i in range(18):
            bit = (v_bits >> i) & 1
            r = i // 3
            c = size - 11 + (i % 3)
            set_fn(r, c, bit)
            set_fn(c, r, bit)

    return grid, reserved


def _apply_format_info(grid: list[list[int | None]], size: int, mask: int) -> None:
    fmt = _bch_format(0b00, mask)  # ECC M = 00; bit 14 is MSB, bit 0 is LSB

    def b(bit_pos: int) -> int:
        return (fmt >> bit_pos) & 1

    # Top-left copy (around top-left finder)
    for idx, col in enumerate([0, 1, 2, 3, 4, 5, 7, 8]):
        grid[8][col] = b(14 - idx)
    grid[7][8] = b(6)
    for row in range(6):
        grid[row][8] = b(row)

    # Split copy (bottom-left vertical + top-right horizontal)
    for i in range(7):
        grid[size - 1 - i][8] = b(14 - i)
    for i in range(8):
        grid[8][size - 8 + i] = b(7 - i)


def _place_data_bits(grid: list[list[int | None]], reserved: list[list[bool]], bit_stream: list[int]) -> None:
    size = len(grid)
    bit_idx = 0
    col = size - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                c = col + dc
                if not reserved[r][c]:
                    bit = bit_stream[bit_idx] if bit_idx < len(bit_stream) else 0
                    grid[r][c] = bit
                    bit_idx += 1
        upward = not upward
        col -= 2


def _mask_condition(mask: int, r: int, c: int) -> bool:
    if mask == 0:
        return (r + c) % 2 == 0
    if mask == 1:
        return r % 2 == 0
    if mask == 2:
        return c % 3 == 0
    if mask == 3:
        return (r + c) % 3 == 0
    if mask == 4:
        return (r // 2 + c // 3) % 2 == 0
    if mask == 5:
        return ((r * c) % 2 + (r * c) % 3) == 0
    if mask == 6:
        return (((r * c) % 2 + (r * c) % 3) % 2) == 0
    return (((r + c) % 2 + (r * c) % 3) % 2) == 0


def _penalty_score(grid: list[list[int]]) -> int:
    size = len(grid)
    score = 0

    # Rule 1: 5+ consecutive same-color modules
    for r in range(size):
        run_color = grid[r][0]
        run_len = 1
        for c in range(1, size):
            if grid[r][c] == run_color:
                run_len += 1
            else:
                if run_len >= 5:
                    score += 3 + (run_len - 5)
                run_color = grid[r][c]
                run_len = 1
        if run_len >= 5:
            score += 3 + (run_len - 5)

    for c in range(size):
        run_color = grid[0][c]
        run_len = 1
        for r in range(1, size):
            if grid[r][c] == run_color:
                run_len += 1
            else:
                if run_len >= 5:
                    score += 3 + (run_len - 5)
                run_color = grid[r][c]
                run_len = 1
        if run_len >= 5:
            score += 3 + (run_len - 5)

    # Rule 2: 2x2 blocks
    for r in range(size - 1):
        for c in range(size - 1):
            v = grid[r][c]
            if v == grid[r][c + 1] == grid[r + 1][c] == grid[r + 1][c + 1]:
                score += 3

    # Rule 3: finder-like patterns
    p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0]
    p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]
    for r in range(size):
        row = grid[r]
        for c in range(size - 10):
            seg = row[c:c + 11]
            if seg == p1 or seg == p2:
                score += 40
    for c in range(size):
        col = [grid[r][c] for r in range(size)]
        for r in range(size - 10):
            seg = col[r:r + 11]
            if seg == p1 or seg == p2:
                score += 40

    # Rule 4: dark ratio
    dark = sum(sum(row) for row in grid)
    pct = (dark * 100) / (size * size)
    prev5 = int(pct // 5) * 5
    next5 = prev5 + 5
    score += min(abs(prev5 - 50) // 5, abs(next5 - 50) // 5) * 10
    return score


def generate_qr_matrix(text: str) -> list[list[int]]:
    payload = text.encode('utf-8')
    version = _choose_version(len(payload))
    codewords = _encode_data_codewords(payload, version)
    final_bytes = _interleave_blocks(codewords, version)

    bit_stream: list[int] = []
    for byte in final_bytes:
        for b in range(7, -1, -1):
            bit_stream.append((byte >> b) & 1)
    bit_stream.extend([0] * _REMAINDER_BITS[version])

    base_grid, reserved = _build_base_matrix(version)
    size = len(base_grid)
    _place_data_bits(base_grid, reserved, bit_stream)

    best_grid = None
    best_score = None
    for mask in range(8):
        cand = [
            [
                ((base_grid[r][c] or 0) ^ (1 if (not reserved[r][c] and _mask_condition(mask, r, c)) else 0))
                for c in range(size)
            ]
            for r in range(size)
        ]
        _apply_format_info(cand, size, mask)
        sc = _penalty_score(cand)
        if best_score is None or sc < best_score:
            best_score = sc
            best_grid = cand
    return best_grid


def generate_qr_svg(text: str, quiet_zone: int = 4, module_size: int = 4) -> str:
    matrix = generate_qr_matrix(text)
    size = len(matrix)
    total = (size + 2 * quiet_zone) * module_size
    paths = []
    for r, row in enumerate(matrix):
        for c, val in enumerate(row):
            if val:
                x = (c + quiet_zone) * module_size
                y = (r + quiet_zone) * module_size
                paths.append(f"M{x},{y}h{module_size}v{module_size}h-{module_size}z")
    d = "".join(paths)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" '
        f'width="220" height="220" shape-rendering="crispEdges">'
        f'<rect width="100%" height="100%" fill="#ffffff"/>'
        f'<path d="{d}" fill="#000000"/>'
        f'</svg>'
    )


def generate_qr_data_uri(text: str) -> str:
    svg = generate_qr_svg(text)
    b64 = base64.b64encode(svg.encode('utf-8')).decode('ascii')
    return f"data:image/svg+xml;base64,{b64}"
