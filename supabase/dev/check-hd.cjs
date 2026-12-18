// In-memory fixtures only. No Supabase connection or existing images.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const sharp = require('sharp')
function load(name, deps) {
  const exports = {}
  const source = fs.readFileSync('src/lib/' + name + '.ts','utf8')
  const js = ts.transpileModule(source, {compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop:true
  }}).outputText
  new Function('exports','require',js)(exports, k=>deps[k])
  return exports
}
const hd = load('hd-image', {})
const {importHD} = load('import-hd', {'./hd-image':hd, sharp})
;(async()=>{
  for (const [w,h,orientation,x,y] of [
    [3840,2160,1,1280,720], [2160,3840,1,720,1280], [2400,1800,6,720,960],
    [1600,1600,1,720,720], [320,180,1,320,180], [3000,600,1,1280,256],
  ]) {
    const source = await sharp({create:{width:w,height:h,channels:3,background:'blue'}})
      .jpeg().withMetadata({orientation}).toBuffer()
    const result = await sharp(await importHD(source)).metadata()
    assert.deepEqual([result.width,result.height,result.format],[x,y,'webp'])
    let closed = false
    global.createImageBitmap = async () => ({width:orientation===6?h:w,height:orientation===6?w:h,close(){closed=true}})
    global.document = {createElement:()=>({
      getContext:()=>({drawImage(bitmap,left,top,width,height){assert.deepEqual([width,height],[x,y])}}),
      toBlob(done,type){done(new Blob(['test'],{type}))}
    })}
    const input = new File([source],'photo.jpg',{type:'image/jpeg'})
    const output = await hd.hdImage(input)
    assert.equal(output===input, w===x && h===y)
    assert.ok(closed)
  }
  await assert.rejects(importHD(Buffer.from('invalid')))
  console.log('HD imports and browser upload logic OK')
})().catch(err=>{console.error(err);process.exitCode=1})
