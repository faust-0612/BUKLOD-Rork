import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useClassroomTheme } from '@/hooks/useClassroomTheme';
import { supabase } from '@/lib/supabase';
import { formatGradeRule, parseGradeRule, type GradeRules } from '@/lib/education/smartGradeImport.mjs';

type Props = {classroomId:string; rules:GradeRules; rleWeight:number; onSaved:()=>Promise<void>};

export function ClassroomConversionRules({classroomId,rules,rleWeight,onSaved}:Props) {
  const {theme}=useClassroomTheme();
  const [open,setOpen]=useState(false);
  const [academic,setAcademic]=useState(formatGradeRule(rules.academic));
  const [rle,setRle]=useState(formatGradeRule(rules.rle));
  const [raw,setRaw]=useState(rules.rle_mode==='RAW');
  const [finalOnly,setFinalOnly]=useState(rules.apply==='FINAL');
  const [term,setTerm]=useState('PRELIM');
  const [title,setTitle]=useState('');
  const [max,setMax]=useState('');
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const button=(label:string,press:()=>void)=><Pressable key={label} accessibilityRole="button" disabled={busy} onPress={press}
    style={{padding:9,borderRadius:8,backgroundColor:theme.chip}}>
    <Text style={{color:theme.ink,fontWeight:'700'}}>{label}</Text>
  </Pressable>;
  const input=(label:string,value:string,onChangeText:(v:string)=>void)=><View style={{gap:4}}>
    <Text style={{color:theme.ink}}>{label}</Text>
    <TextInput value={value} editable={!busy} accessibilityLabel={label} onChangeText={onChangeText}
      style={{color:theme.ink,borderColor:theme.border,borderWidth:1,borderRadius:8,padding:8}}/>
  </View>;
  const submit=async(addItem:boolean)=>{
    if(busy)return;
    setBusy(true);setNotice('');
    try{
      const parameters=addItem?{
        p_classroom_id:classroomId,p_title:title.trim(),p_term:term,p_max:Number(max)
      }:{
        p_classroom_id:classroomId,
        p_rules:{
          academic:parseGradeRule(academic),rle:raw&&!finalOnly?parseGradeRule(rle):'RAW',
          rle_mode:raw?'RAW':'EQUIVALENT',apply:finalOnly?'FINAL':'COMPONENT'
        }
      };
      const {error}=await (supabase as any).rpc(
        addItem?'buklod_classroom_add_rle_item_v1':'buklod_classroom_grading_rules_v1',parameters);
      if(error)throw error;
      if(addItem){setTitle('');setMax('');}
      await onSaved();
      setNotice(addItem?'RLE assessment ready for import.':'Grading rules saved. Recompute drafts before release.');
    }catch(e:any){setNotice(e?.message??'Could not save grading rules.');}
    finally{setBusy(false);}
  };
  return <View style={{gap:8}}>
    {button(open?'Close conversion settings':'Review conversion settings',()=>setOpen(!open))}
    {open&&<>
      <Text style={{color:theme.muted}}>Use RAW for an unchanged percentage, TRANSMUTED_50_BASE for the existing 50-base scheme, or your approved 0–100 table. Enter comma-separated minimum=equivalent pairs starting at zero. Each minimum is inclusive. Values and contributions round to four decimals.</Text>
      {button(finalOnly?'✓ Convert once after weighting':'Convert once after weighting',()=>setFinalOnly(true))}
      {button(finalOnly?'Convert each component':'✓ Convert each component',()=>setFinalOnly(false))}
      {input(finalOnly?'Final conversion':'Academic category conversion',academic,setAcademic)}
      {rleWeight>0&&<>
        {button(raw?'RLE final equivalent':'✓ RLE final equivalent',()=>setRaw(false))}
        {button(raw?'✓ RLE raw assessments':'RLE raw assessments',()=>setRaw(true))}
        {raw&&!finalOnly&&input('RLE conversion',rle,setRle)}
        <Text style={{color:theme.muted}}>Raw RLE uses the sum of earned points divided by the sum of all configured maxima. Every assessment must be released. An already-final equivalent cannot be converted again.</Text>
      </>}
      {button('Approve and save conversion',()=>void submit(false))}
      {rleWeight>0&&rules.rle_mode==='RAW'&&<>
        <Text style={{color:theme.ink,fontWeight:'700'}}>Add a raw RLE assessment</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:4}}>
          {['PRELIM','MIDTERM','SEMIFINALS','FINALS'].map(key=>button((key===term?'✓ ':'')+key,()=>setTerm(key)))}
        </View>
        {input('Clinical assessment title',title,setTitle)}
        {input('Maximum points',max,setMax)}
        {button('Add assessment',()=>void submit(true))}
      </>}
    </>}
    {!!notice&&<Text accessibilityLiveRegion="polite" style={{color:theme.ink}}>{notice}</Text>}
  </View>;
}
