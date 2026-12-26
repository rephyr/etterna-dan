//! Etterna charts in, osu!mania dans out. Runs as wasm in the browser and in
//! Node; the functions at the bottom are what JavaScript calls.

pub mod sha1;
pub mod sm;

use dan_calc::{Chart, Error, Estimate, Family};
use dan_core::rate_vibro::{check_rate_vibro, RateVibroCheck};
use dan_core::dan_eligibility::inspect_chart_dan_eligibility;
use sm::{Note, SmChart, SmFile};
use std::fmt::Write;

/// The .osu text of a chart, at OD 8. Rolls become holds; mines, fakes and warped notes are left out.
pub fn to_osu(file: &SmFile, chart: &SmChart) -> String {
    let cols = sm::columns(&chart.steps_type).unwrap_or(4);
    let taps: Vec<&Note> = chart.notes.iter().filter(|n| matches!(n.kind, 1 | 2 | 5)).collect();
    let mut rows: Vec<i64> = taps.iter().flat_map(|n| [n.row, n.end]).collect();
    rows.sort_unstable();
    rows.dedup();
    let times = chart.timing.times(&rows);
    let at = |row: i64| rows.binary_search(&row).ok().and_then(|i| times[i]);
    let bpm_rows: Vec<i64> = chart.timing.bpms.iter().map(|b| (b.0 * sm::ROWS_PER_BEAT).round_ties_even() as i64).collect();
    let bpm_times = chart.timing.times(&bpm_rows);
    let first = taps.iter().find_map(|n| at(n.row)).unwrap_or(0.0);
    let shift = if first < 0.0 { 1000.0 - first } else { 0.0 };

    let mut out = String::new();
    let _ = write!(
        out,
        "osu file format v14\n\n[General]\nMode: 3\n\n[Metadata]\nTitle:{}\nArtist:{}\nCreator:\nVersion:{}\n\n[Difficulty]\nHPDrainRate:8\nCircleSize:{cols}\nOverallDifficulty:8\nApproachRate:5\nSliderMultiplier:1.4\nSliderTickRate:1\n\n[Events]\n\n[TimingPoints]\n",
        file.title.replace('\n', " "), file.artist.replace('\n', " "), "4K"
    );
    for (t, b) in bpm_times.iter().zip(&chart.timing.bpms) {
        if let (Some(t), true) = (t, b.1 > 0.0) {
            let _ = writeln!(out, "{},{},4,2,0,100,1,0", (t + shift).round(), 60_000.0 / b.1);
        }
    }
    out.push_str("\n[HitObjects]\n");
    for n in taps {
        let Some(start) = at(n.row).map(|t| (t + shift).round()) else { continue };
        let x = (n.col * 2 + 1) * 256 / cols;
        match at(n.end).map(|t| (t + shift).round()) {
            Some(end) if n.kind == 2 && end > start => {
                let _ = writeln!(out, "{x},192,{start},128,0,{end}:0:0:0:0:");
            }
            _ => {
                let _ = writeln!(out, "{x},192,{start},1,0,0:0:0:0:");
            }
        }
    }
    out
}

fn quote(s: &str) -> String {
    let mut o = String::from("\"");
    for c in s.chars() {
        match c {
            '"' | '\\' => {
                o.push('\\');
                o.push(c);
            }
            c if (c as u32) < 32 => o.push(' '),
            c => o.push(c),
        }
    }
    o.push('"');
    o
}

/// `{"r":rate,"side":"rc","dan":9.41,"tiles":["tech"],"vibro":false,...}`; `dan` is null when the chart has none.
fn rate_json(rate: f64, v: &RateVibroCheck, estimate: Result<Estimate, Error>) -> String {
    let e = match estimate {
        Ok(e) => e,
        Err(e) => return format!("{{\"r\":{rate},\"dan\":null,\"error\":{}}}", quote(&e.0)),
    };
    let mut o = format!("{{\"r\":{rate}");
    match &e.primary {
        Some(d) => {
            let side = if d.family == Family::Ln { "ln" } else { "rc" };
            let _ = write!(o, ",\"side\":\"{side}\",\"dan\":{},\"conf\":{:.3}", d.raw_dan, d.confidence);
        }
        None => o.push_str(",\"dan\":null"),
    }
    let _ = write!(o, ",\"tiles\":[{}]", e.tiles.iter().map(|t| quote(t)).collect::<Vec<_>>().join(","));
    let _ = write!(o, ",\"vibro\":{},\"vibroShare\":{}", v.vibro || v.unrateable || v.jumptrill, v.adjustment.as_ref().map_or(0.0, |a| a.judgement_share));
    if let Some(m) = &e.msd {
        let _ = write!(o, ",\"msd\":{{{}}}", m.iter().filter(|(_, v)| v.is_finite()).map(|(k, v)| format!("{}:{v:.3}", quote(k))).collect::<Vec<_>>().join(","));
    }
    o.push('}');
    o
}

thread_local! {
    static FILE: std::cell::RefCell<SmFile> = Default::default();
    static OUT: std::cell::RefCell<String> = Default::default();
}

fn give(s: String) -> usize {
    OUT.with(|o| {
        *o.borrow_mut() = s;
        o.borrow().len()
    })
}

#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(len.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `ptr` must come from `alloc(len)`, filled with `len` bytes; it is freed here.
#[no_mangle]
pub unsafe extern "C" fn read_file(ptr: *mut u8, len: usize) -> usize {
    let bytes = Vec::from_raw_parts(ptr, len, len.max(1));
    let file = sm::parse(&String::from_utf8_lossy(&bytes));
    let list: Vec<String> = file.charts.iter().map(|c| {
        let heads = c.notes.iter().filter(|n| matches!(n.kind, 1 | 2 | 5)).count();
        format!("{{\"type\":{},\"diff\":{},\"key\":{},\"notes\":{heads}}}", quote(&c.steps_type), quote(&c.difficulty), quote(&c.key))
    }).collect();
    FILE.with(|f| *f.borrow_mut() = file);
    give(format!("[{}]", list.join(",")))
}

#[no_mangle]
pub extern "C" fn osu_text(index: usize) -> usize {
    give(FILE.with(|f| {
        let f = f.borrow();
        f.charts.get(index).map_or_else(String::new, |c| to_osu(&f, c))
    }))
}

/// Rates one chart of the file `read_file` got. `rates` are whole percents.
///
/// # Safety
/// `rates` must come from `alloc(count * 4)`, filled with `count` i32s; it is freed here.
#[no_mangle]
pub unsafe extern "C" fn rate_chart(index: usize, rates: *mut u8, count: usize) -> usize {
    let bytes = Vec::from_raw_parts(rates, count * 4, (count * 4).max(1));
    let rates: Vec<f64> = bytes.chunks_exact(4).map(|b| i32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64 / 100.0).collect();
    let osu = FILE.with(|f| {
        let f = f.borrow();
        f.charts.get(index).map(|c| to_osu(&f, c))
    });
    give(osu.map_or_else(|| "null".into(), |osu| rates_json(&osu, &rates)))
}

/// Rates the text of a .osu file, like `rate_chart`.
///
/// # Safety
/// `ptr` and `rates` must come from `alloc`, as in `read_file` and `rate_chart`; both are freed here.
#[no_mangle]
pub unsafe extern "C" fn rate_osu(ptr: *mut u8, len: usize, rates: *mut u8, count: usize) -> usize {
    let osu = Vec::from_raw_parts(ptr, len, len.max(1));
    let bytes = Vec::from_raw_parts(rates, count * 4, (count * 4).max(1));
    let rates: Vec<f64> = bytes.chunks_exact(4).map(|b| i32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f64 / 100.0).collect();
    give(rates_json(&String::from_utf8_lossy(&osu), &rates))
}

fn rates_json(osu: &str, rates: &[f64]) -> String {
    let chart = Chart::new(osu);
    let eligible = chart.map().notes.len() > 20 && inspect_chart_dan_eligibility(chart.map()).eligible;
    let vibro: Vec<RateVibroCheck> = rates.iter().map(|&r| check_rate_vibro(chart.map(), r, false, false)).collect();
    let wanted: Vec<(f64, bool)> = rates.iter().zip(&vibro).map(|(&r, v)| (r, v.adjustment.is_some())).collect();
    let list: Vec<String> = chart.estimates(&wanted).into_iter().zip(rates.iter().zip(&vibro)).map(|(e, (&r, v))| rate_json(r, v, e)).collect();
    format!("{{\"eligible\":{eligible},\"notes\":{},\"length\":{:.1},\"rates\":[{}]}}", chart.map().notes.len(), chart.map().total_length / 1000.0, list.join(","))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha1_matches() {
        assert_eq!(sha1::hex(b"abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
    }

    #[test]
    fn stops_warps_and_holds() {
        let sm = "#TITLE:a\\:b;\n#OFFSET:-1.0;\n#BPMS:0=60,2=120;\n#STOPS:1=0.5;\n#NOTES:\n dance-single:\n :\n Hard:\n 1:\n 0:\n1000\n0200\n0300\n000M\n;";
        let f = sm::parse(sm);
        assert_eq!(f.title, "a:b");
        let c = &f.charts[0];
        assert_eq!(c.timing.times(&[0, 48, 96, 144]), vec![Some(1000.0), Some(2000.0), Some(3500.0), Some(4000.0)]);
        let osu = to_osu(&f, c);
        assert!(osu.contains("64,192,1000,1,0") && osu.contains("192,192,2000,128,0,3500:"), "{osu}");
        let warp = sm::Timing { bpms: vec![(0.0, 60.0)], warps: vec![(1.0, 2.0)], ..Default::default() };
        assert_eq!(warp.times(&[0, 48, 96, 144, 192]), vec![Some(0.0), None, None, Some(1000.0), Some(2000.0)]);
        // the old .sm way to warp: a negative BPM that the next one catches up with
        let neg = sm::Timing { bpms: vec![(0.0, 60.0), (1.0, -60.0), (2.0, 60.0)], ..Default::default() };
        assert_eq!(neg.times(&[48, 96, 144, 192]), vec![Some(1000.0), None, Some(1000.0), Some(2000.0)]);
    }
}
