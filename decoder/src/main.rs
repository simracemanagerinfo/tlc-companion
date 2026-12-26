//! TLC frame decoder: bounded, read-only stream bridge to lztans.
//! All compressed input and decoded output remain local.
#![forbid(unsafe_code)]
use std::io::{self, Read, Write};

const MAX_COMPRESSED: usize = 262_144;
const MAX_RAW: usize = 131_072;

fn decode_frames(mut input: impl Read, mut output: impl Write) -> io::Result<()> {
    loop {
        let mut header = [0u8; 8];
        match input.read(&mut header[..1])? {
            0 => return Ok(()),
            1 => input.read_exact(&mut header[1..])?,
            _ => unreachable!(),
        }
        let compressed_len = u32::from_le_bytes(header[..4].try_into().unwrap()) as usize;
        let raw_len = u32::from_le_bytes(header[4..].try_into().unwrap()) as usize;
        if compressed_len == 0 || compressed_len > MAX_COMPRESSED || raw_len == 0 || raw_len > MAX_RAW {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "invalid frame size"));
        }
        let mut compressed = vec![0; compressed_len];
        input.read_exact(&mut compressed)?;
        let mut raw = vec![0; raw_len];
        let consumed = lztans::decode(&compressed, &mut raw)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "unsupported or invalid compressed stream"))?;
        if consumed != compressed_len {
            return Err(io::Error::new(io::ErrorKind::InvalidData, "compressed length mismatch"));
        }
        output.write_all(&raw)?;
        output.flush()?;
    }
}

fn main() {
    if std::env::args_os().len() != 1 {
        eprintln!("invalid invocation");
        std::process::exit(2);
    }
    if decode_frames(io::stdin().lock(), io::stdout().lock()).is_err() {
        eprintln!("decoder failed: incomplete, unsupported or invalid frame");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clean_eof() {
        let mut out = Vec::new();
        decode_frames(&[][..], &mut out).unwrap();
        assert!(out.is_empty());
    }
    #[test]
    fn partial_header_rejected() {
        assert!(decode_frames(&[1, 0, 0][..], Vec::new()).is_err());
    }
    #[test]
    fn oversized_frame_rejected() {
        let mut frame = (MAX_COMPRESSED as u32 + 1).to_le_bytes().to_vec();
        frame.extend(1u32.to_le_bytes());
        assert!(decode_frames(frame.as_slice(), Vec::new()).is_err());
    }
    #[test]
    fn stored_kraken_frame() {
        let frame = [6, 0, 0, 0, 4, 0, 0, 0, 0xcc, 0x06, b'G', b'V', b'A', b'S'];
        let mut out = Vec::new();
        decode_frames(&frame[..], &mut out).unwrap();
        assert_eq!(out.as_slice(), b"GVAS");
    }
    #[test]
    fn invalid_compressed_data_rejected() {
        let frame = [1, 0, 0, 0, 1, 0, 0, 0, 0];
        let mut out = Vec::new();
        assert!(decode_frames(&frame[..], &mut out).is_err());
        assert!(out.is_empty());
    }
}
