//! All offsets use UTF-16 code units, exactly as in DOM ranges. No Unicode
//! normalization: tabs, raw line endings and even unpaired surrogates round-trip.

fn space(c: u16) -> bool {
    matches!(c, 9..=13 | 32 | 160 | 0x1680 | 0x2000..=0x200a
        | 0x2028 | 0x2029 | 0x202f | 0x205f | 0x3000 | 0xfeff)
}

pub fn count(text: &[u16], include_spaces: bool) -> u32 {
    let mut n = 0;
    let mut high = false;
    for &unit in text {
        let paired = high && (0xdc00..=0xdfff).contains(&unit);
        n += u32::from(!paired && (include_spaces || !space(unit)));
        high = (0xd800..=0xdbff).contains(&unit);
    }
    n
}

fn edge(c: u16) -> bool {
    matches!(c, 9 | 32 | 0x3000)
}

/// A single pass over lines. Delay blank lines until a following non-empty one,
/// so neither the split array nor a second trimmed copy of the body is needed.
pub fn format(text: &[u16], spaces: bool, indent: bool, gap: i32, into: &mut Vec<u16>) {
    let mut start = 0;
    let mut newline: &[u16] = &[];
    let mut blank = 0;
    while start < text.len() {
        let mut end = start;
        while end < text.len() && !matches!(text[end], 10 | 13) {
            end += 1;
        }
        let mut line = &text[start..end];
        start = end;
        if end < text.len() {
            start += 1;
            if text[end] == 13 && text.get(start) == Some(&10) {
                start += 1;
            }
            if newline.is_empty() {
                newline = &text[end..start];
            }
        }
        if line.iter().all(|&c| space(c)) {
            blank += 1;
            continue;
        }
        if !into.is_empty() {
            for _ in 0..=if gap < 0 { blank } else { gap as usize } {
                into.extend_from_slice(newline);
            }
        }
        blank = 0;
        if spaces || indent {
            while !line.is_empty() && edge(line[0]) {
                line = &line[1..];
            }
        }
        if spaces {
            while !line.is_empty() && edge(line[line.len() - 1]) {
                line = &line[..line.len() - 1];
            }
        }
        if indent {
            into.extend_from_slice(&[0x3000, 0x3000]);
        }
        into.extend_from_slice(line);
    }
}

/// Literal, non-overlapping matches. KMP also bounds repeated-prefix searches
/// (e.g. a long line of the same character). The callback can stop after one page.
fn matches(body: &[u16], query: &[u16], mut hit: impl FnMut(usize) -> bool) {
    if query.is_empty() || query.len() > body.len() {
        return;
    }
    if query.len() == 1 {
        for (i, &c) in body.iter().enumerate() {
            if c == query[0] && !hit(i) {
                break;
            }
        }
        return;
    }

    let mut prefix = vec![0; query.len()];
    let mut matched = 0;
    for i in 1..query.len() {
        while matched != 0 && query[matched] != query[i] {
            matched = prefix[matched - 1];
        }
        if query[matched] == query[i] {
            matched += 1;
        }
        prefix[i] = matched;
    }
    matched = 0;
    for (i, &c) in body.iter().enumerate() {
        while matched != 0 && query[matched] != c {
            matched = prefix[matched - 1];
        }
        if query[matched] == c {
            matched += 1;
            if matched == query.len() {
                if !hit(i + 1 - matched) {
                    break;
                }
                matched = 0;
            }
        }
    }
}

/// Collect a page plus a sparse seek table. The table is downsampled in place
/// for heavily repeated text instead of allocating one offset per match.
pub fn scan(
    body: &[u16],
    query: &[u16],
    skip: usize,
    limit: usize,
    full: bool,
    out: &mut Vec<u32>,
) {
    let mut count = 0;
    let mut stride = 50;
    let mut points = Vec::new();
    out.extend_from_slice(&[0, 0, 0]); // count, hits, stride
    matches(body, query, |offset| {
        if full && count % stride == 0 {
            if points.len() == 4096 {
                stride *= 2;
                for i in 0..2048 {
                    points[i] = points[2 * i];
                }
                points.truncate(2048);
            }
            points.push(offset as u32);
        }
        if count >= skip && out.len() - 3 < limit {
            out.push(offset as u32);
        }
        count += 1;
        full || out.len() - 3 < limit
    });
    out[0] = count as u32;
    out[1] = (out.len() - 3) as u32;
    out[2] = stride as u32;
    out.extend_from_slice(&points);
}

pub fn replace(body: &[u16], query: &[u16], value: &[u16], into: &mut Vec<u16>) -> u32 {
    let mut cursor = 0;
    let mut changed = 0;
    matches(body, query, |offset| {
        into.extend_from_slice(&body[cursor..offset]);
        into.extend_from_slice(value);
        cursor = offset + query.len();
        changed += 1;
        true
    });
    if changed > 0 {
        into.extend_from_slice(&body[cursor..]);
    }
    changed
}
