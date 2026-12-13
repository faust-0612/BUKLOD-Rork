const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validConnectReadReceipt(value) {
 return !!value && typeof value.userId==='string' && UUID.test(value.userId) &&
  (value.mode==='direct'||value.mode==='scope') &&
  typeof value.containerId==='string' && UUID.test(value.containerId) &&
  typeof value.messageId==='string' && UUID.test(value.messageId);
}
export function latestVisibleConnectReadReceipt(context, rows, viewableIds) {
 for(let i=rows.length-1;i>=0;i--){
  const row=rows[i];
  if(!viewableIds.has(row.id)||row.delivery_state==='pending'||row.delivery_state==='not_sent')continue;
  const receipt={...context,messageId:row.id};
  if(validConnectReadReceipt(receipt))return receipt;
 }
 return null;
}
export function connectReadReceiptDedupeKey(receipt) {
 if(!validConnectReadReceipt(receipt))throw Error('Invalid read receipt');
 return receipt.mode+':'+receipt.containerId+':'+receipt.messageId;
}
