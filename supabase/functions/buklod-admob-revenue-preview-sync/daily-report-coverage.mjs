// DEV full-date report coverage helper. Existing live scheduler is not switched to this until atomic batch storage and QA are ready.
export function buildDailyReportCoverage(report, appId, periodKey, lastDate, timeZone) {
  if (timeZone !== 'Asia/Manila' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodKey) || !/^\d{4}-\d{2}-\d{2}$/.test(lastDate) || lastDate.slice(0,7)!==periodKey) throw Error('Invalid Manila report period');
  const end = new Date(lastDate+'T00:00:00Z');
  if (!Number.isFinite(end.valueOf()) || end.toISOString().slice(0,10)!==lastDate) throw Error('Invalid report date');
  if (!Array.isArray(report) || report.length<2 || !report[0]?.header || !report.at(-1)?.footer) throw Error('Incomplete report stream');
  const {header}=report[0], {footer}=report.at(-1);
  const dateKey = (d) => `${String(d?.year).padStart(4,'0')}-${String(d?.month).padStart(2,'0')}-${String(d?.day).padStart(2,'0')}`;
  if (header.localizationSettings?.currencyCode!=='PHP' || dateKey(header.dateRange?.startDate)!==periodKey+'-01' || dateKey(header.dateRange?.endDate)!==lastDate) throw Error('Unexpected report header');
  if (header.reportingTimeZone && header.reportingTimeZone!==timeZone) throw Error('Unexpected report timezone');
  if (footer.warnings?.length) throw Error('Provider report warning: no daily overwrite');
  const rows=report.slice(1,-1);
  if (String(footer.matchingRowCount ?? '')!==String(rows.length)) throw Error('Unconfirmed report completeness');
  const observed=new Map();
  let total=0n;
  for (const item of rows) {
    const r=item?.row;
    if (!r || r.dimensionValues?.APP?.value!==appId) throw Error('Unexpected app or stream item');
    const key=String(r.dimensionValues?.DATE?.value??'');
    if (!/^\d{8}$/.test(key)) throw Error('Invalid day');
    const day=key.slice(0,4)+'-'+key.slice(4,6)+'-'+key.slice(6);
    const dt=new Date(day+'T00:00:00Z');
    if (!Number.isFinite(dt.valueOf()) || dt.toISOString().slice(0,10)!==day || day.slice(0,7)!==periodKey || day>lastDate || observed.has(day)) throw Error('Invalid or duplicated day');
    const micros=String(r.metricValues?.ESTIMATED_EARNINGS?.microsValue??'');
    if (!/^\d+$/.test(micros)) throw Error('Invalid revenue');
    total+=BigInt(micros);
    if (total>1000000000000000n) throw Error('Report exceeds preliminary bound');
    observed.set(day,micros);
  }
  const days=[];
  for(let i=1;i<=end.getUTCDate();i++) {
    const reportDate=periodKey+'-'+String(i).padStart(2,'0');
    days.push({reportDate, earningsMicros:observed.get(reportDate)??null});
  }
  return {totalMicros:total.toString(),days,missingDates:days.filter(d=>d.earningsMicros===null).map(d=>d.reportDate),cashCredited:false};
}
