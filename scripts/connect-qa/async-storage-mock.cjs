const rows=new Map();
module.exports={
 getAllKeys:async()=>[...rows.keys()], multiGet:async keys=>keys.map(key=>[key,rows.get(key)??null]),
 getItem:async key=>rows.get(key)??null,setItem:async(key,value)=>{rows.set(key,value);},
 removeItem:async key=>{rows.delete(key);},multiRemove:async keys=>{for(const key of keys)rows.delete(key);},
 clear:async()=>rows.clear()
};
