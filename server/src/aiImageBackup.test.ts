import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {config} from './config.js';
import {generateImageWithBackup} from './ai/imageGateway.js';
import {generateImage} from './ai/comfy.js';
import {setAiReporter} from './ai/status.js';
vi.mock('./ai/comfy.js',()=>({generateImage:vi.fn()}));
const original={key:config.geminiApiKey,uploads:config.uploadsDir,model:config.geminiImageModel};
let folder:string,messages:string[];
beforeEach(async()=>{folder=await fs.mkdtemp(path.join(os.tmpdir(),'ai-image-test-'));config.uploadsDir=folder;config.geminiApiKey='test';messages=[];setAiReporter(m=>messages.push(m));});
afterEach(async()=>{config.geminiApiKey=original.key;config.uploadsDir=original.uploads;config.geminiImageModel=original.model;vi.unstubAllGlobals();vi.clearAllMocks();setAiReporter(()=>{});await fs.rm(folder,{recursive:true,force:true});});
it('keeps explicitly local image generation local when it succeeds',async()=>{
  vi.mocked(generateImage).mockResolvedValue({path:'/uploads/local.png'});const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  expect(await generateImageWithBackup('map',{},'local')).toEqual({path:'/uploads/local.png'});expect(fetcher).not.toHaveBeenCalled();
});
it('saves the API image after local failure and reports recovery',async()=>{
  vi.mocked(generateImage).mockResolvedValue({error:'offline'});
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  const fetcher=vi.fn(async(_url:string,_init?:RequestInit)=>new Response(JSON.stringify({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png}}]}}]})));vi.stubGlobal('fetch',fetcher);
  const result=await generateImageWithBackup('overhead stone dungeon',{width:1216,height:832},'local');
  expect('path' in result).toBe(true);
  if('path' in result) expect(await fs.readFile(path.join(folder,path.basename(result.path)))).toEqual(Buffer.from(png,'base64'));
  expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body ?? '{}')).generationConfig.imageConfig.aspectRatio).toBe('3:2');
  expect(messages.join(' ')).toMatch(/Switching to Gemini image API backup/);expect(messages.join(' ')).toMatch(/completed the image/);
});
it('reports missing image backup credentials without calling the API',async()=>{
  config.geminiApiKey='';vi.mocked(generateImage).mockResolvedValue({error:'offline'});const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
  expect(await generateImageWithBackup('x',{})).toEqual({error:'offline'});expect(fetcher).not.toHaveBeenCalled();expect(messages.join(' ')).toMatch(/No image API key/);
});
it('fails clearly when an image model returns text only',async()=>{
  vi.mocked(generateImage).mockResolvedValue({error:'offline'});vi.stubGlobal('fetch',vi.fn(async()=>new Response('{"candidates":[]}')));
  expect(await generateImageWithBackup('x',{})).toHaveProperty('error');expect(await fs.readdir(folder)).toEqual([]);
});
it('uses the image API by default without loading a local model',async()=>{
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({candidates:[{content:{parts:[{inlineData:{mimeType:'image/png',data:png}}]}}]}))));
  expect(await generateImageWithBackup('imp',{width:2048,height:2048})).toHaveProperty('path');
  expect(generateImage).not.toHaveBeenCalled();
});
it('falls back to ComfyUI once when the preferred image API fails',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response('{"candidates":[]}')));
  vi.mocked(generateImage).mockResolvedValue({path:'/uploads/local.png'});
  expect(await generateImageWithBackup('imp',{},'api')).toEqual({path:'/uploads/local.png'});
  expect(generateImage).toHaveBeenCalledTimes(1);
  expect(messages.join(' ')).toContain('Switching to local ComfyUI backup');
});

it('requests native transparent PNGs for Nano Banana 3 reference art and saves the final image',async()=>{
  config.geminiImageModel='gemini-nano-banana-3';
  const png=(await sharp(Buffer.from([0,0,0,0,23,45,67,255]),{raw:{width:2,height:1,channels:4}}).png().toBuffer()).toString('base64');
  const fetcher=vi.fn(async(_url:string,_init:RequestInit)=>new Response(JSON.stringify({
    status:'completed',
    steps:[
      {type:'thought',content:[{type:'image',mime_type:'image/png',data:'unusable preview'}]},
      {type:'model_output',content:[{type:'image',mime_type:'image/png',data:png}]},
    ],
  })));
  vi.stubGlobal('fetch',fetcher);
  const result=await generateImageWithBackup('white background',{width:2048,height:2048,transparentBackground:true},'api',undefined,'transparent cutouts');
  const [url,init]=fetcher.mock.calls[0];
  expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
  expect(new Headers(init.headers).get('Api-Revision')).toBe('2026-05-20');
  expect(JSON.parse(String(init.body))).toEqual({
    model:'gemini-nano-banana-3',
    input:[{type:'text',text:'transparent cutouts'}],
    response_format:{type:'image',background:'transparent',mime_type:'image/png',aspect_ratio:'1:1',image_size:'2K'},
  });
  expect(result).toHaveProperty('path');
  if('path' in result)expect(await fs.readFile(path.join(folder,path.basename(result.path)))).toEqual(Buffer.from(png,'base64'));
  expect(generateImage).not.toHaveBeenCalled();
});

it('keeps the white-background prompt for local reference-art fallback',async()=>{
  config.geminiImageModel='gemini-nano-banana-3';
  const opaque=(await sharp({create:{width:2,height:1,channels:3,background:'#fefefe'}}).png().toBuffer()).toString('base64');
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({
    status:'completed',steps:[{type:'model_output',content:[{type:'image',mime_type:'image/png',data:opaque}]}],
  }))));
  vi.mocked(generateImage).mockResolvedValue({path:'/uploads/local.png'});
  const options={width:2048,height:2048,turnaround:true,transparentBackground:true};
  expect(await generateImageWithBackup('white background',options,'api',undefined,'transparent cutouts')).toEqual({path:'/uploads/local.png'});
  expect(generateImage).toHaveBeenCalledWith('white background',options);
});
