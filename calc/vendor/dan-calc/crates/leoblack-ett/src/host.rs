//! MinaCalc runs in the page (or in Node) next to this module: JavaScript holds
//! its wasm builds and answers this import. Replaces upstream's wasmtime engine.

use crate::versions::EttVersion;

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "minacalc")]
extern "C" {
    fn compute(version: i32, keycount: i32, rate: f32, goal: f32, masks: *const u32, times: *const f32, rows: i32, out: *mut f32) -> i32;
}

#[cfg(not(target_arch = "wasm32"))]
unsafe fn compute(_: i32, _: i32, _: f32, _: f32, _: *const u32, _: *const f32, _: i32, _: *mut f32) -> i32 {
    0
}

pub fn run(version: EttVersion, keycount: i32, rate: f64, goal: f64, masks: &[u32], times: &[f32]) -> Result<[f32; 8], String> {
    let id = match version {
        EttVersion::V0720 | EttVersion::V0723 => 723,
        EttVersion::V0740 => 740,
        EttVersion::V0750 => 750,
        _ => return Err(format!("MinaCalc {} is not here", version.key())),
    };
    let rows = masks.len().min(times.len()) as i32;
    let mut out = [0f32; 8];
    // SAFETY: both slices hold `rows` items and `out` has room for the 8 values.
    let ok = unsafe { compute(id, keycount, rate as f32, goal as f32, masks.as_ptr(), times.as_ptr(), rows, out.as_mut_ptr()) };
    if ok == 0 { Err("minacalc failed".into()) } else { Ok(out) }
}
