//! Reads .sm and .ssc charts the way Etterna does: notes, timing and chart key.

use crate::sha1;

pub const ROWS_PER_BEAT: f64 = 48.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Note {
    pub row: i64,
    pub col: usize,
    pub kind: u8,
    /// Last row of a hold or roll, else the note's own row
    pub end: i64,
}

#[derive(Clone, Debug, Default)]
pub struct Timing {
    pub offset: f64,
    pub bpms: Vec<(f64, f64)>,
    pub stops: Vec<(f64, f64)>,
    pub delays: Vec<(f64, f64)>,
    pub warps: Vec<(f64, f64)>,
}

#[derive(Clone, Debug, Default)]
pub struct SmChart {
    pub steps_type: String,
    pub difficulty: String,
    pub meter: String,
    pub description: String,
    pub notes: Vec<Note>,
    pub timing: Timing,
    pub key: String,
}

#[derive(Clone, Debug, Default)]
pub struct SmFile {
    pub title: String,
    pub artist: String,
    pub charts: Vec<SmChart>,
}

pub fn columns(steps_type: &str) -> Option<usize> {
    match steps_type {
        "dance-single" => Some(4),
        _ => None,
    }
}

fn strip_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for line in text.split('\n') {
        out.push_str(line.find("//").map_or(line, |i| &line[..i]).trim_end_matches('\r'));
        out.push('\n');
    }
    out
}

/// `#NAME:value;` pairs. A `#` at the start of a line also ends a value whose `;` is missing.
fn tags(text: &str) -> Vec<(String, &str)> {
    let b = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'#' {
            i += 1;
            continue;
        }
        let start = i + 1;
        let mut j = start;
        while j < b.len() && b[j] != b':' && b[j] != b';' {
            j += 1;
        }
        if j >= b.len() {
            break;
        }
        let name = text[start..j].trim().to_ascii_uppercase();
        if b[j] == b';' {
            out.push((name, ""));
            i = j + 1;
            continue;
        }
        let value = j + 1;
        let mut k = value;
        while k < b.len() {
            if b[k] == b'\\' {
                k += 2;
                continue;
            }
            if b[k] == b';' {
                break;
            }
            if b[k] == b'#' && text[value..k].rfind('\n').is_some_and(|n| text[value + n..k].trim().is_empty()) {
                break;
            }
            k += 1;
        }
        let k = k.min(b.len());
        out.push((name, &text[value..k]));
        i = if k < b.len() && b[k] == b'#' { k } else { k + 1 };
    }
    out
}

fn num(s: &str) -> f64 {
    let t = s.trim();
    let end = t.char_indices().find(|(i, c)| !(c.is_ascii_digit() || *c == '.' || *c == 'e' || *c == 'E' || ((*c == '-' || *c == '+') && (*i == 0 || matches!(t.as_bytes()[i - 1], b'e' | b'E'))))).map_or(t.len(), |(i, _)| i);
    t[..end].parse().unwrap_or(0.0)
}

fn pairs(s: &str) -> Vec<(f64, f64)> {
    let mut v: Vec<(f64, f64)> = s.split(',').filter_map(|p| p.split_once('=')).map(|(a, b)| (num(a), num(b))).collect();
    v.sort_by(|a, b| a.0.total_cmp(&b.0));
    v
}

fn text_of(s: &str) -> String {
    s.trim().replace('\\', "")
}

fn parse_notes(data: &str, cols: usize) -> Vec<Note> {
    let mut notes: Vec<Note> = Vec::new();
    let mut open: Vec<Option<usize>> = vec![None; cols];
    for (measure, block) in data.split(',').enumerate() {
        let lines: Vec<&str> = block.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
        for (i, line) in lines.iter().enumerate() {
            let beat = (measure as f64 + i as f64 / lines.len() as f64) * 4.0;
            let row = (beat * ROWS_PER_BEAT).round_ties_even() as i64;
            let mut col = 0;
            let mut depth = 0;
            for ch in line.bytes() {
                match ch {
                    b'[' | b'{' | b'<' => depth += 1,
                    b']' | b'}' | b'>' => depth -= 1,
                    _ if depth > 0 => {}
                    _ => {
                        if col >= cols {
                            break;
                        }
                        let kind = match ch {
                            b'1' => 1,
                            b'2' | b'4' => 2,
                            b'M' | b'm' => 4,
                            b'L' | b'l' => 5,
                            b'A' => 6,
                            b'K' => 7,
                            b'F' | b'f' => 8,
                            _ => 0,
                        };
                        if ch == b'3' {
                            if let Some(at) = open[col].take() {
                                notes[at].end = row;
                            }
                        } else if kind != 0 {
                            // a head whose tail never came is an ordinary tap
                            if kind != 4 && kind != 8 {
                                if let Some(at) = open[col].take() {
                                    notes[at].kind = 1;
                                }
                            }
                            if kind == 2 {
                                open[col] = Some(notes.len());
                            }
                            notes.push(Note { row, col, kind, end: row });
                        }
                        col += 1;
                    }
                }
            }
        }
    }
    for at in open.into_iter().flatten() {
        notes[at].kind = 1;
    }
    notes.sort_by_key(|n| (n.row, n.col));
    notes.dedup_by_key(|n| (n.row, n.col));
    notes
}

impl Timing {
    fn bpm_at_row(&self, row: i64) -> f64 {
        let mut bpm = self.bpms.first().map_or(60.0, |b| b.1);
        for &(beat, value) in &self.bpms {
            if (beat * ROWS_PER_BEAT).round_ties_even() as i64 > row {
                break;
            }
            bpm = value;
        }
        bpm
    }

    /// Milliseconds of each row (ascending), or `None` where a warp skips it
    pub fn times(&self, rows: &[i64]) -> Vec<Option<f64>> {
        // order inside one row: warp, delay, the notes, then stop and BPM change
        let mut events: Vec<(i64, u8, f64)> = Vec::new();
        let row = |b: f64| (b * ROWS_PER_BEAT).round_ties_even() as i64;
        events.extend(self.bpms.iter().map(|&(b, v)| (row(b), 4, v)));
        events.extend(self.stops.iter().map(|&(b, v)| (row(b), 3, v)));
        events.extend(self.delays.iter().map(|&(b, v)| (row(b), 1, v)));
        events.extend(self.warps.iter().map(|&(b, v)| (row(b), 0, v)));
        events.extend(rows.iter().enumerate().map(|(i, &r)| (r, 2, i as f64)));
        events.sort_by(|a, b| (a.0, a.1).cmp(&(b.0, b.1)));

        let mut out = vec![None; rows.len()];
        let mut bpm = self.bpms.first().map_or(60.0, |b| b.1);
        let mut at_row = 0i64;
        let mut t = -self.offset * 1000.0;
        let mut furthest = t;
        let mut warp_to = i64::MIN;
        for (r, kind, value) in events {
            let from = at_row.max(warp_to.min(r));
            if bpm != 0.0 {
                t += (r - from) as f64 / ROWS_PER_BEAT * 60_000.0 / bpm;
            }
            at_row = r;
            match kind {
                0 => warp_to = warp_to.max(r + row(value)),
                1 | 3 => {
                    furthest = furthest.max(t);
                    t += value * 1000.0;
                }
                4 => {
                    furthest = furthest.max(t);
                    bpm = value;
                }
                _ => {
                    if r >= warp_to && t >= furthest - 1e-6 {
                        furthest = t;
                        out[value as usize] = Some(t);
                    }
                }
            }
        }
        out
    }
}

fn chart_key(notes: &[Note], timing: &Timing, cols: usize) -> String {
    let mut text = String::new();
    let mut i = 0;
    while i < notes.len() {
        let row = notes[i].row;
        let mut kinds = vec![0u8; cols];
        while i < notes.len() && notes[i].row == row {
            kinds[notes[i].col] = notes[i].kind;
            i += 1;
        }
        for k in kinds {
            text.push((b'0' + k) as char);
        }
        text.push_str(&((timing.bpm_at_row(row) as f32 + 0.374643f32) as i32).to_string());
    }
    format!("X{}", sha1::hex(text.as_bytes()))
}

fn timing_tag(t: &mut Timing, name: &str, value: &str) -> bool {
    match name {
        "OFFSET" => t.offset = num(value),
        "BPMS" => t.bpms = pairs(value),
        "STOPS" | "FREEZES" => t.stops = pairs(value),
        "DELAYS" => t.delays = pairs(value),
        "WARPS" => t.warps = pairs(value),
        _ => return false,
    }
    true
}

pub fn parse(text: &str) -> SmFile {
    let clean = strip_comments(text.trim_start_matches('\u{feff}'));
    let mut file = SmFile::default();
    let mut song = Timing::default();
    let mut ssc: Option<SmChart> = None;
    let finish = |file: &mut SmFile, mut c: SmChart| {
        if let Some(cols) = columns(&c.steps_type) {
            c.key = chart_key(&c.notes, &c.timing, cols);
        }
        file.charts.push(c);
    };
    for (name, value) in tags(&clean) {
        match name.as_str() {
            "TITLE" => file.title = text_of(value),
            "ARTIST" => file.artist = text_of(value),
            "NOTEDATA" => {
                ssc = Some(SmChart { timing: song.clone(), ..Default::default() });
            }
            "NOTES" | "NOTES2" => {
                if let Some(mut c) = ssc.take() {
                    if let Some(cols) = columns(&c.steps_type) {
                        c.notes = parse_notes(value, cols);
                    }
                    finish(&mut file, c);
                    continue;
                }
                let parts: Vec<&str> = value.splitn(6, ':').collect();
                if parts.len() < 6 {
                    continue;
                }
                let steps_type = parts[0].trim().to_ascii_lowercase();
                let notes = columns(&steps_type).map_or_else(Vec::new, |cols| parse_notes(parts[5], cols));
                finish(&mut file, SmChart {
                    steps_type,
                    description: text_of(parts[1]),
                    difficulty: parts[2].trim().to_string(),
                    meter: parts[3].trim().to_string(),
                    notes,
                    timing: song.clone(),
                    key: String::new(),
                });
            }
            other => match &mut ssc {
                Some(c) => match other {
                    "STEPSTYPE" => c.steps_type = value.trim().to_ascii_lowercase(),
                    "DESCRIPTION" => c.description = text_of(value),
                    "DIFFICULTY" => c.difficulty = value.trim().to_string(),
                    "METER" => c.meter = value.trim().to_string(),
                    _ => {
                        timing_tag(&mut c.timing, other, value);
                    }
                },
                None => {
                    timing_tag(&mut song, other, value);
                }
            },
        }
    }
    file
}
