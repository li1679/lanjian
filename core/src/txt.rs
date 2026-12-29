// Keep offsets in the same UTF-16 coordinate system as the editor and source substrings.
// The caller joins a line spanning multiple input blocks and never splits a CRLF pair.
pub fn lines(text: &[u16], out: &mut Vec<u32>) {
    out.clear();
    let mut start = 0;
    let mut cursor = 0;
    while cursor < text.len() {
        let code = text[cursor];
        if code == 10 || code == 13 {
            let end = cursor;
            cursor += 1;
            if code == 13 && text.get(cursor) == Some(&10) {
                cursor += 1;
            }
            out.extend_from_slice(&[start as u32, end as u32, cursor as u32]);
            start = cursor;
        } else {
            cursor += 1;
        }
    }
    if start < cursor {
        out.extend_from_slice(&[start as u32, cursor as u32, cursor as u32]);
    }
}
