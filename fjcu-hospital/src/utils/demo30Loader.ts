export type ModelKey = 'catboost' | 'xgb' | 'rf' | 'svm' | 'lgr';

export interface ModelPrediction {
  pred: string; // 'ICU' | '住院' | '出院'
  dischargeProb: number;
  wardProb: number;
  icuProb: number;
}

export interface PatientDemoRow {
  rank: number;
  rowId: number;
  name: string;
  voteResult: string;
  targetProb: number;
  dischargeVotes: number;
  wardVotes: number;
  icuVotes: number;
  dischargeProb: number;
  wardProb: number;
  icuProb: number;
  chiefComplaint: string;
  vitals: {
    hsex: number;
    age: number;
    degree: number;
    temperature: number;
    pulse: number;
    RR: number;
    SBP: number;
    DBP: number;
    spo2: number;
  };
  models: Record<ModelKey, ModelPrediction>;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export async function loadDemo30(): Promise<PatientDemoRow[]> {
  const res = await fetch('/demo30.csv');
  const text = await res.text();
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const headers = splitCsvLine(lines[0]);

  return lines.slice(1).map((line) => {
    const cols = splitCsvLine(line);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });

    const makeModel = (prefix: ModelKey): ModelPrediction => ({
      pred: row[`${prefix}_判定`],
      dischargeProb: Number(row[`${prefix}_出院機率`]) || 0,
      wardProb: Number(row[`${prefix}_住院機率`]) || 0,
      icuProb: Number(row[`${prefix}_ICU機率`]) || 0,
    });

    return {
      rank: Number(row['順位']),
      rowId: Number(row['row_id']),
      name: row['name'],
      voteResult: row['判定'],
      // ▼ 補在這裡（對應 PatientDemoRow 介面） ▼
      targetProb: Number(row['該類機率']) || 0,
      dischargeVotes: Number(row['出院票']) || 0,
      wardVotes: Number(row['住院票']) || 0,
      icuVotes: Number(row['ICU票']) || 0,
      dischargeProb: Number(row['出院機率']) || 0,
      wardProb: Number(row['住院機率']) || 0,
      icuProb: Number(row['ICU機率']) || 0,
      // ▲▲▲
      chiefComplaint: row['主訴'],
      vitals: {
        hsex: Number(row['hsex']),
        age: Number(row['age']),
        degree: Number(row['degree']),
        temperature: Number(row['temperature']),
        pulse: Number(row['pulse']),
        RR: Number(row['RR']),
        SBP: Number(row['SBP']),
        DBP: Number(row['DBP']),
        spo2: Number(row['spo2']),
      },
      models: {
        catboost: makeModel('catboost'),
        xgb: makeModel('xgb'),
        rf: makeModel('rf'),
        svm: makeModel('svm'),
        lgr: makeModel('lgr'),
      },
    };
  });
}