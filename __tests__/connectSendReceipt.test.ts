import { mergeConnectServerMessages } from '../src/lib/connectChatWindow';
import { connectServerId, insertConnectMessage } from '../src/lib/connectSendReceipt';
jest.mock('expo-crypto', () => ({randomUUID: () => '01234567-1234-4234-8234-0123456789ab'}));
const id = '01234567-1234-4234-8234-0123456789ab';
const created_at = '2026-12-01T00:00:00Z';
const payload = {sender_id:'owner',thread_id:'room',body:'same text',attachment_path:null};
test('exact primary key resolves a lost response without writing a second row', async () => {
 const q:any={insert:jest.fn().mockReturnThis(),select:jest.fn().mockReturnThis(),eq:jest.fn().mockReturnThis(),single:jest.fn().mockResolvedValue({error:{code:'23505'}}),maybeSingle:jest.fn().mockResolvedValue({data:{id,created_at,...payload},error:null})};
 await expect(insertConnectMessage({from:()=>q},'buklod_connect_direct_messages',payload,'local-'+id)).resolves.toEqual({id,created_at});
 expect(q.insert).toHaveBeenCalledTimes(1);
 expect(q.insert).toHaveBeenCalledWith({...payload,id});
 expect(q.eq).toHaveBeenCalledWith('thread_id','room');
 expect(q.eq).toHaveBeenCalledWith('sender_id','owner');
});
test('mismatched payload is not accepted as an acknowledgement', async () => {
 const error={code:'23505'};
 const q:any={insert:jest.fn().mockReturnThis(),select:jest.fn().mockReturnThis(),eq:jest.fn().mockReturnThis(),single:jest.fn().mockResolvedValue({error}),maybeSingle:jest.fn().mockResolvedValue({data:{id,created_at,...payload,body:'different'}})};
 await expect(insertConnectMessage({from:()=>q},'buklod_connect_direct_messages',payload,'local-'+id)).rejects.toEqual(error);
});
test('identical text from another send never removes a pending UUID', () => {
 const row={id:'other',created_at,sender_id:'owner',body:'same text'};
 const pending={...row,id:'local-'+id,delivery_state:'pending' as const};
 expect(mergeConnectServerMessages([row],[pending])).toHaveLength(2);
 expect(mergeConnectServerMessages([{...row,id}],[{...pending,delivery_state:'not_sent'}])).toHaveLength(1);
 expect(connectServerId('local-legacy')).toBeNull();
});
