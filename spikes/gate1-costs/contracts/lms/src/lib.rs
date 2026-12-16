//! Gate 1c: RFC 8554 LMS verification (SHA-256, n = 32, h = 10) on the SHA-256 host function.
#![no_std]
use soroban_sdk::{Bytes, BytesN, Env, contract, contractimpl};

const N: usize = 32;
const H: u32 = 10;
const LMS_SHA256_M32_H10: u32 = 6;
const D_PBLC: u16 = 0x8080;
const D_MESG: u16 = 0x8181;
const D_LEAF: u16 = 0x8282;
const D_INTR: u16 = 0x8383;
/// Largest `p` used here (w = 4).
const MAX_P: usize = 67;

#[contract]
pub struct Lms;

fn sha256(env: &Env, data: &[u8]) -> [u8; N] {
    env.crypto().sha256(&Bytes::from_slice(env, data)).to_bytes().to_array()
}

fn read_u32(b: &Bytes, at: u32) -> u32 {
    let mut out = [0u8; 4];
    b.slice(at..at + 4).copy_into_slice(&mut out);
    u32::from_be_bytes(out)
}

fn read_n(b: &Bytes, at: u32) -> [u8; N] {
    let mut out = [0u8; N];
    b.slice(at..at + N as u32).copy_into_slice(&mut out);
    out
}

/// RFC 8554 section 3.1.3: the i-th w-bit digit of `s`.
fn coef(s: &[u8], i: usize, w: usize) -> u8 {
    let per_byte = 8 / w;
    let shift = w * (per_byte - 1 - (i % per_byte));
    (s[i / per_byte] >> shift) & (((1u16 << w) - 1) as u8)
}

#[contractimpl]
impl Lms {
    /// `pk` is `u32 lms_type || u32 ots_type || I || T[1]`; `sig` is an RFC 8554 LMS signature.
    pub fn verify(env: Env, pk: BytesN<56>, msg: Bytes, sig: Bytes) {
        let pk = pk.to_array();
        assert_eq!(u32::from_be_bytes(pk[0..4].try_into().unwrap()), LMS_SHA256_M32_H10);
        let ots_type = u32::from_be_bytes(pk[4..8].try_into().unwrap());
        // (w, p, checksum left shift) from RFC 8554 table 1.
        let (w, p, ls): (usize, usize, u32) = match ots_type {
            3 => (4, 67, 4),
            4 => (8, 34, 0),
            _ => panic!("unsupported LM-OTS type"),
        };
        let id = &pk[8..24];
        let root = &pk[24..56];

        assert_eq!(sig.len() as usize, 4 + 4 + N + p * N + 4 + H as usize * N);
        let q = read_u32(&sig, 0);
        assert!(q < (1 << H));
        assert_eq!(read_u32(&sig, 4), ots_type);
        let c = read_n(&sig, 8);
        let y_at = 8 + N as u32;
        let type_at = y_at + (p * N) as u32;
        assert_eq!(read_u32(&sig, type_at), LMS_SHA256_M32_H10);
        let path_at = type_at + 4;

        // Q = H(I || q || D_MESG || C || message)
        let mut prefix = [0u8; 54];
        prefix[..16].copy_from_slice(id);
        prefix[16..20].copy_from_slice(&q.to_be_bytes());
        prefix[20..22].copy_from_slice(&D_MESG.to_be_bytes());
        prefix[22..].copy_from_slice(&c);
        let mut input = Bytes::from_slice(&env, &prefix);
        input.append(&msg);
        let digest = env.crypto().sha256(&input).to_bytes().to_array();

        let max = (1u32 << w) - 1;
        let sum: u32 = (0..N * 8 / w).map(|i| max - u32::from(coef(&digest, i, w))).sum();
        let mut q_cksm = [0u8; N + 2];
        q_cksm[..N].copy_from_slice(&digest);
        q_cksm[N..].copy_from_slice(&((sum << ls) as u16).to_be_bytes());

        // z[i] = the end of chain i; Kc = H(I || q || D_PBLC || z[0] .. z[p-1])
        let mut kc_input = [0u8; 22 + MAX_P * N];
        kc_input[..16].copy_from_slice(id);
        kc_input[16..20].copy_from_slice(&q.to_be_bytes());
        kc_input[20..22].copy_from_slice(&D_PBLC.to_be_bytes());
        let mut step = [0u8; 23 + N];
        step[..16].copy_from_slice(id);
        step[16..20].copy_from_slice(&q.to_be_bytes());
        for i in 0..p {
            let mut tmp = read_n(&sig, y_at + (i * N) as u32);
            step[20..22].copy_from_slice(&(i as u16).to_be_bytes());
            for j in u32::from(coef(&q_cksm, i, w))..max {
                step[22] = j as u8;
                step[23..].copy_from_slice(&tmp);
                tmp = sha256(&env, &step);
            }
            kc_input[22 + i * N..22 + (i + 1) * N].copy_from_slice(&tmp);
        }
        let kc = sha256(&env, &kc_input[..22 + p * N]);

        let mut node = (1u32 << H) + q;
        let mut leaf = [0u8; 22 + N];
        leaf[..16].copy_from_slice(id);
        leaf[16..20].copy_from_slice(&node.to_be_bytes());
        leaf[20..22].copy_from_slice(&D_LEAF.to_be_bytes());
        leaf[22..].copy_from_slice(&kc);
        let mut tmp = sha256(&env, &leaf);
        let mut inner = [0u8; 22 + 2 * N];
        inner[..16].copy_from_slice(id);
        inner[20..22].copy_from_slice(&D_INTR.to_be_bytes());
        for level in 0..H {
            let sibling = read_n(&sig, path_at + level * N as u32);
            let (left, right) = if node & 1 == 1 { (sibling, tmp) } else { (tmp, sibling) };
            node /= 2;
            inner[16..20].copy_from_slice(&node.to_be_bytes());
            inner[22..22 + N].copy_from_slice(&left);
            inner[22 + N..].copy_from_slice(&right);
            tmp = sha256(&env, &inner);
        }
        assert!(tmp == root, "bad signature");
    }
}
