// Fixed-size blocks avoid repeatedly copying growing output and bound metadata
// even when a transport delivers many tiny chunks. Decode only after collection.
export class BoundedBytes {
 constructor(limit){if(!Number.isSafeInteger(limit)||limit<0)throw new RangeError('Invalid byte limit.');this.limit=limit;this.length=0;this.blocks=[];}
 push(value){
  const bytes=Buffer.isBuffer(value)?value:Buffer.from(value);
  if(bytes.length>this.limit-this.length)return false;
  let offset=0;
  while(offset<bytes.length){
   const index=Math.floor(this.length/65536),at=this.length%65536;
   const block=this.blocks[index] ?? (this.blocks[index]=Buffer.allocUnsafe(Math.min(65536,this.limit-index*65536)));
   const count=Math.min(block.length-at,bytes.length-offset);
   bytes.copy(block,at,offset,offset+count);this.length+=count;offset+=count;
  }
  return true;
 }
 buffer(){return Buffer.concat(this.blocks.map((block,index)=>block.subarray(0,Math.min(block.length,this.length-index*65536))),this.length);}
}
