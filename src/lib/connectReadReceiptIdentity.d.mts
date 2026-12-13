export type ConnectReadReceipt={userId:string;mode:'direct'|'scope';containerId:string;messageId:string};
export function validConnectReadReceipt(value:unknown):value is ConnectReadReceipt;
export function latestVisibleConnectReadReceipt(context:Omit<ConnectReadReceipt,'messageId'>,rows:readonly {id:string;delivery_state?:string|null}[],viewableIds:ReadonlySet<string>):ConnectReadReceipt|null;
export function connectReadReceiptDedupeKey(receipt:ConnectReadReceipt):string;
