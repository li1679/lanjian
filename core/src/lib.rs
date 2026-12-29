//! Portable core for the WebView and workers. The caller fills a reusable
//! input slice then synchronously consumes the output before the next call.
//! No pointers supplied by JavaScript are ever dereferenced by Rust.
mod text;
mod txt;
use sha2::{Digest, Sha256};
use std::cell::RefCell;

#[derive(Default)]
struct Buffers {
    input: Vec<u16>,
    output: Vec<u16>,
    numbers: Vec<u32>,
    bytes: Vec<u8>,
    digest: Sha256,
}

thread_local! {
    static BUFFERS: RefCell<Buffers> = RefCell::new(Buffers::default());
}

#[no_mangle]
pub extern "C" fn prepare(units: usize) -> *mut u16 {
    BUFFERS.with_borrow_mut(|b| {
        b.input.resize(units, 0);
        b.output.clear();
        b.numbers.clear();
        b.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn count(include_spaces: bool) -> u32 {
    BUFFERS.with_borrow(|b| text::count(&b.input, include_spaces))
}

#[no_mangle]
pub extern "C" fn lines() {
    BUFFERS.with_borrow_mut(|b| txt::lines(&b.input, &mut b.numbers));
}

#[no_mangle]
pub extern "C" fn format(spaces: bool, indent: bool, gap: i32) {
    BUFFERS.with_borrow_mut(|b| text::format(&b.input, spaces, indent, gap, &mut b.output));
}

#[no_mangle]
pub extern "C" fn scan(query_size: usize, skip: usize, limit: usize, full: bool) {
    BUFFERS.with_borrow_mut(|b| {
        let (query, body) = b.input.split_at(query_size);
        text::scan(body, query, skip, limit, full, &mut b.numbers);
    });
}

#[no_mangle]
pub extern "C" fn replace(query_size: usize, value_size: usize) -> u32 {
    BUFFERS.with_borrow_mut(|b| {
        let (query, rest) = b.input.split_at(query_size);
        let (value, body) = rest.split_at(value_size);
        text::replace(body, query, value, &mut b.output)
    })
}

#[no_mangle]
pub extern "C" fn numbers() -> *const u32 {
    BUFFERS.with_borrow(|b| b.numbers.as_ptr())
}
#[no_mangle]
pub extern "C" fn numbers_len() -> usize {
    BUFFERS.with_borrow(|b| b.numbers.len())
}
#[no_mangle]
pub extern "C" fn output() -> *const u16 {
    BUFFERS.with_borrow(|b| b.output.as_ptr())
}
#[no_mangle]
pub extern "C" fn output_len() -> usize {
    BUFFERS.with_borrow(|b| b.output.len())
}

// Each file stream owns a separate instance. Only the current block crosses
// the boundary; the v2 envelope hashes exactly the UTF-8 payload bytes.
#[no_mangle]
pub extern "C" fn file_buffer(size: usize) -> *mut u8 {
    BUFFERS.with_borrow_mut(|b| {
        b.bytes.resize(size, 0);
        b.bytes.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn file_update() {
    BUFFERS.with_borrow_mut(|b| b.digest.update(&b.bytes));
}
#[no_mangle]
pub extern "C" fn file_finish() -> *const u8 {
    BUFFERS.with_borrow_mut(|b| {
        b.bytes.clear();
        b.bytes.extend_from_slice(&b.digest.finalize_reset());
        b.bytes.as_ptr()
    })
}
