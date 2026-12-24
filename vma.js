/* Inland-Verpflegungspauschalen 2026: bewusst bestätigte betriebliche Abwesenheit,
   nicht automatisch aus Arbeitszeiten. Die Tagesbeträge werden nie addiert. */
const VMA_MODES={day:'Auswärtstätigkeit ohne Übernachtung',arrival:'Anreisetag mit Übernachtung',departure:'Abreisetag mit Übernachtung',full:'24 Stunden auswärts',excluded:'Nicht ansetzen'};
function vmaMinutes(value){
  if(typeof value!=='string'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value))return null;
  const [h,m]=value.split(':').map(Number);return h*60+m;
}
function vmaTime(min){return String(Math.floor(min/60)).padStart(2,'0')+':'+String(min%60).padStart(2,'0')}
function vmaDuration(min){return Math.floor(min/60)+' h '+String(min%60).padStart(2,'0')+' min'}
function vmaValid(v){
  if(!v||!Object.hasOwn(VMA_MODES,v.mode)) return false;
  if(v.mode==='excluded')return true;
  if(!v.confirmed||!String(v.place||'').trim()||!String(v.reason||'').trim())return false;
  if(v.mode==='day'){const a=vmaMinutes(v.start),b=vmaMinutes(v.end);return a!==null&&b!==null&&b>a}
  return true;
}
function vmaDayRows(entries,month){
  const days=new Map();
  for(const entry of entries){
    if(!entry||entry.deletedAt||!/^\d{4}-\d{2}-\d{2}$/.test(entry.date)||!entry.date.startsWith(month+'-'))continue;
    if(!days.has(entry.date))days.set(entry.date,[]);
    days.get(entry.date).push(entry);
  }
  return [...days].sort(([a],[b])=>a.localeCompare(b)).map(([date,records])=>{
    const checked=records.filter(e=>vmaValid(e.vma));
    const eligible=checked.filter(e=>e.vma.mode!=='excluded');
    const pending=records.length-checked.length;
    const modes=[...new Set(eligible.map(e=>e.vma.mode))];
    const intervals=eligible.filter(e=>e.vma.mode==='day').map(e=>[vmaMinutes(e.vma.start),vmaMinutes(e.vma.end)]).sort((a,b)=>a[0]-b[0]);
    const merged=[];
    for(const [a,b] of intervals){const last=merged[merged.length-1];if(last&&a<=last[1])last[1]=Math.max(last[1],b);else merged.push([a,b])}
    const minutes=merged.reduce((n,[a,b])=>n+b-a,0);
    // Ein Sondertyp am Tag reicht aus; unterschiedliche Übernachtungstypen müssen geklärt werden.
    const special=modes.filter(m=>m!=='day');
    const conflict=special.length>1;
    const mode=conflict?'conflict':special[0]||(modes.includes('day')?'day':'excluded');
    const amount=conflict?0:mode==='full'?28:['arrival','departure'].includes(mode)?14:mode==='day'&&minutes>480?14:0;
    return {date,records,eligible,pending,conflict,mode,minutes,intervals:merged,amount};
  });
}
function vmaFormUpdate(){
  const mode=document.getElementById('vmaMode').value;
  document.getElementById('vmaTripFields').hidden=!mode||mode==='excluded';
  document.getElementById('vmaTimeFields').hidden=mode!=='day';
}
function vmaSetForm(v,project){
  const mode=v&&Object.hasOwn(VMA_MODES,v.mode)?v.mode:'';
  document.getElementById('vmaMode').value=mode;
  document.getElementById('vmaStart').value=v?.start||'';
  document.getElementById('vmaEnd').value=v?.end||'';
  document.getElementById('vmaPlace').value=v?.place||project?.address||'';
  document.getElementById('vmaReason').value=v?.reason||'';
  document.getElementById('vmaConfirmed').checked=Boolean(v?.confirmed);
  vmaFormUpdate();
}
function vmaReadForm(project){
  const mode=document.getElementById('vmaMode').value;
  if(!mode)return null;
  if(mode==='excluded')return {mode};
  const v={mode,start:mode==='day'?document.getElementById('vmaStart').value:'',end:mode==='day'?document.getElementById('vmaEnd').value:'',place:document.getElementById('vmaPlace').value.trim()||String(project?.address||'').trim(),reason:document.getElementById('vmaReason').value.trim(),confirmed:document.getElementById('vmaConfirmed').checked};
  if(!vmaValid(v))throw new Error('Verpflegung: Bitte Ort, Anlass, gültige Abwesenheitszeit und Voraussetzungen bestätigen.');
  return v;
}
function vmaEntryText(v){
  if(!vmaValid(v))return 'Verpflegung: noch nicht geprüft';
  if(v.mode==='excluded')return 'Verpflegung: nicht angesetzt';
  return 'Verpflegung: '+(v.mode==='day'?v.start+'–'+v.end:VMA_MODES[v.mode]);
}
function vmaSaveIssuer(){
  try{localStorage.setItem('allround_weber_vma_issuer',document.getElementById('vmaIssuer').value.trim())}catch(e){}
}
function vmaOpenMonth(){
  try{const saved=localStorage.getItem('allround_weber_vma_issuer');if(saved!==null)document.getElementById('vmaIssuer').value=saved}catch(e){}
  const input=document.getElementById('vmaMonth');
  input.value=(getSelectedDiaryDate()||localIsoDate()).slice(0,7);
  document.getElementById('vmaMonthCard').hidden=false;
  vmaRenderMonth();
  document.getElementById('vmaMonthCard').scrollIntoView({behavior:'smooth',block:'start'});
}
function vmaRenderMonth(){
  const card=document.getElementById('vmaMonthCard');if(!card||card.hidden)return;
  const month=document.getElementById('vmaMonth').value;
  const rows=vmaDayRows(db.diary||[],month);
  const sum=rows.reduce((n,r)=>n+r.amount,0);
  const pending=rows.reduce((n,r)=>n+r.pending,0),conflicts=rows.filter(r=>r.conflict).length;
  document.getElementById('vmaTotal').textContent=formatMoney(sum);
  document.getElementById('vmaStatus').textContent=rows.filter(r=>r.amount).length+' berechtigte Tage · '+pending+' ungeprüfte Einträge'+(conflicts?' · '+conflicts+' widersprüchliche Tage':'');
  document.getElementById('vmaExportBtn').disabled=!sum||!!conflicts;
  document.getElementById('vmaMonthRows').innerHTML=rows.length?rows.map(r=>{
    const names=[...new Set(r.records.map(e=>e.site||'Baustelle'))].join(', ');
    const detail=r.conflict?'Widerspruch – bitte bearbeiten':r.mode==='day'?vmaDuration(r.minutes):VMA_MODES[r.mode]||'';
    return '<div class="item" style="align-items:flex-start"><div class="grow"><b>'+escapeHtml(r.date.split('-').reverse().join('.'))+'</b><div class="muted">'+escapeHtml(names)+'</div><div class="muted">'+escapeHtml(detail)+(r.pending?' · '+r.pending+' ungeprüft':'')+'</div><button class="btn btn2" type="button" onclick="vmaGoDate(\''+r.date+'\')">Tag öffnen</button></div><b class="green">'+escapeHtml(formatMoney(r.amount))+'</b></div>';
  }).join(''):'<div class="muted">Keine Tagebucheinträge im ausgewählten Monat.</div>';
}
function vmaGoDate(date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
  toggleDiaryForm(false);selectDiaryDate(date);
  document.getElementById('entries').scrollIntoView({behavior:'smooth',block:'start'});
}
function vmaPdfLines(month,rows,issuer='Allround Weber'){
  const lastDate=new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate();
  const total=rows.reduce((n,r)=>n+r.amount,0);
  const now=new Date(),end=new Date(Number(month.slice(0,4)),Number(month.slice(5,7))-1,lastDate);
  const lines=[
    issuer,
    'Eigenbeleg: VMA-'+month, 'Belegdatum: '+(end>now?now:end).toLocaleDateString('de-DE'),
    'Abrechnungszeitraum: '+month.slice(5,7)+'.'+month.slice(0,4), 'Nur betriebliche Auswärtstätigkeiten im Inland',
    'Kategorie: Verpflegungsmehraufwendungen | Keine Umsatzsteuer',
    ''
  ];
  rows.filter(r=>r.amount>0&&!r.conflict).forEach(r=>{
    lines.push(r.date.split('-').reverse().join('.')+' | '+(r.mode==='day'?vmaDuration(r.minutes):VMA_MODES[r.mode])+' | '+formatMoney(r.amount));
    if(r.mode==='day')lines.push('Abwesenheit: '+r.intervals.map(([a,b])=>vmaTime(a)+'–'+vmaTime(b)).join(', '));
    r.eligible.forEach(e=>lines.push('  '+(e.site||'Baustelle')+' | '+e.vma.place+' | '+e.vma.reason));
    lines.push('');
  });
  lines.push('Gesamtbetrag: '+formatMoney(total),'Pauschalen: > 8 Std. 14 EUR; An-/Abreisetag 14 EUR; 24 Std. 28 EUR.',
    'Nur bestätigte berechtigte Abwesenheiten; Dreimonatsfrist manuell geprüft.',
    'Erstellt: '+new Date().toLocaleDateString('de-DE'));
  return lines;
}
async function vmaExport(){
  try{
    const month=document.getElementById('vmaMonth').value;
    if(!/^\d{4}-\d{2}$/.test(month))return toast('Bitte einen Monat wählen');
    const issuer=document.getElementById('vmaIssuer').value.trim();
    if(!issuer)return toast('Bitte Name / Unternehmen für den Eigenbeleg eintragen');
    vmaSaveIssuer();
    const rows=vmaDayRows(db.diary||[],month);
    if(rows.some(r=>r.conflict))return toast('Bitte widersprüchliche Tage prüfen');
    if(!rows.some(r=>r.amount))return toast('Keine berechtigten Tage vorhanden');
    const pending=rows.reduce((n,r)=>n+r.pending,0);
    if(pending&&!confirm(pending+' Einträge sind noch ungeprüft. Nur bestätigte Beträge exportieren?'))return;
    if(!confirm('Eigenbeleg erstellen? Bitte prüfen, dass alle Zeiten korrekt sind, die Dreimonatsfrist eingehalten wurde und der Monat nicht doppelt gebucht wird.'))return;
    const filename='VMA-'+month+'.pdf';
    const blob=buildTextArchivePdfBlob(null,vmaPdfLines(month,rows,issuer),'Eigenbeleg – Verpflegungsmehraufwand','Verpflegungspauschale');
    const file=new File([blob],filename,{type:'application/pdf'});
    if(navigator.share){let can=true;try{if(navigator.canShare)can=navigator.canShare({files:[file]})}catch(e){can=false}if(can){try{await navigator.share({title:'Eigenbeleg Verpflegung',files:[file]});toast('PDF bereit');return}catch(e){if(e?.name==='AbortError')return}}}
    const url=URL.createObjectURL(blob), a=document.createElement('a');a.href=url;a.download=filename;a.rel='noopener';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);toast('Eigenbeleg exportiert');
  }catch(e){console.error(e);toast('PDF-Export fehlgeschlagen')}
}
