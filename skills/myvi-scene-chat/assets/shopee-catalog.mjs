export const catalogRoot='catalog/shopee/my';
export const catalogMaxAgeMs=3*24*60*60*1000;
const generationId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const numericId=/^\d{1,20}$/;

export function catalogPartition(itemId,digits=4){
 return itemId.slice(-digits).padStart(digits,'0');
}

export async function readCatalogProduct(bucket,{shopId,itemId},{allowExpiredTitle=false}={}){
 if(!numericId.test(shopId)||!numericId.test(itemId))return null;
 const pointer=await bucket.get(catalogRoot+'/current.json');
 if(!pointer||pointer.size>4096)return null;
 const {generation,createdAt,partitionDigits=4}=await pointer.json();
 if(!generationId.test(generation)||!Number.isSafeInteger(createdAt)||![2,3,4].includes(partitionDigits))return null;
 const age=Date.now()-createdAt;
 const expired=age>catalogMaxAgeMs;
 if(age<0||expired&&!allowExpiredTitle)return null;
 const partition=await bucket.get(catalogRoot+'/'+generation+'/'+catalogPartition(itemId,partitionDigits)+'.json');
 if(!partition||partition.size>5_000_000)return null;
 const item=(await partition.json())[shopId+':'+itemId];
 if(!item)return null;
 return expired?{title:item.title}:item;
}
