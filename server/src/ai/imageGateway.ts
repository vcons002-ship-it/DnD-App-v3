import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { config } from '../config.js';
import { generateImage, type ComfyResult } from './comfy.js';
import { apiRequest } from './apiRequest.js';
import { reportAi } from './status.js';
import {closestImageAspect,padMapReference,restoreMapMask} from './imageFraming.js';
export {closestImageAspect} from './imageFraming.js';

type ImageOptions = NonNullable<Parameters<typeof generateImage>[1]> & {
  preserveMapFraming?: boolean;
  transparentBackground?: boolean;
};
type ImageReference = {mimeType:string;data:string};

export function supportsNativeImageAlpha(model=config.geminiImageModel) {
  return model==='gemini-nano-banana-3';
}

export async function generateLocalImage(prompt: string, options?: ImageOptions, signal?: AbortSignal) {
  signal?.throwIfAborted();
  let result: Awaited<ReturnType<typeof generateImage>>;
  try { result = await generateImage(prompt, options); }
  catch { result = { error: 'Local image generation failed.' }; }
  if ('error' in result && result.completionUnconfirmed) return result;
  signal?.throwIfAborted();
  return result;
}

/** Prefer Gemini for generated art, with ComfyUI available as a backup. */
export async function generateImageWithBackup(prompt:string, options?: ImageOptions, prefer: 'local' | 'api' = 'api',signal?:AbortSignal,apiPrompt=prompt): Promise<ComfyResult> {
  signal?.throwIfAborted();
  if (prefer === 'api' && config.geminiApiKey) {
    reportAi(`Generating art with the Gemini image API (${config.geminiImageModel}).`);
    const api = await generateApiImage(apiPrompt, options,[],signal);
    signal?.throwIfAborted();
    if (!('error' in api)) return api;
    reportAi('Image API failed after its retry attempts. Switching to local ComfyUI backup.');
  } else if (prefer === 'api') {
    reportAi('No image API key is configured. Using local ComfyUI backup.');
  }
  const local = await generateLocalImage(prompt, options, signal);
  if(!('error' in local)) return local;
  if (prefer === 'api') { reportAi('Neither the image API nor local ComfyUI could complete the image.'); return local; }
  if(!config.geminiApiKey) {
    reportAi('Local image generation failed; no Gemini API key is configured for backup.');
    return local;
  }
  reportAi('Local image generation failed. Switching to Gemini image API backup.');
  return generateApiImage(apiPrompt, options,[],signal);
}

export async function generateApiImage(prompt:string, options?:ImageOptions, referenceImages:ImageReference[] = [],signal?:AbortSignal) {
  const negative = options?.negative?.trim();
  if (negative) prompt += `\nAvoid these unwanted elements: ${negative}`;
  const framed=options?.preserveMapFraming&&referenceImages.length===1?await padMapReference(Buffer.from(referenceImages[0].data,'base64')):undefined;
  if(framed){
    referenceImages=[{mimeType:'image/png',data:framed.image.toString('base64')}];
    prompt+=' The reference includes dark padding around the map. Preserve the entire canvas and padding exactly; annotate only existing map features. Do not crop, zoom, or stretch the map.';
  }
  const aspectRatio=framed?.framing.aspectRatio??closestImageAspect(options?.width??768,options?.height??768);
  const imageSize=(options?.width??0)>=2048?'2K':undefined;
  const nativeAlpha=!!options?.transparentBackground&&!options.preserveMapFraming&&supportsNativeImageAlpha();
  const requestOptions={signal,timeoutMs:nativeAlpha?300000:180000,label:`Gemini image API (${config.geminiImageModel})`};
  const headers={'Content-Type':'application/json','x-goog-api-key':config.geminiApiKey};
  let image:Partial<ImageReference>|undefined;
  if(nativeAlpha){
    type ImageContent={type:string;mime_type?:string;data?:string};
    type Interaction={status?:string;steps?:{type:string;content?:ImageContent[]}[]};
    const result=await apiRequest<Interaction>('https://generativelanguage.googleapis.com/v1beta/interactions',{
      method:'POST',headers:{...headers,'Api-Revision':'2026-05-20'},body:JSON.stringify({
        model:config.geminiImageModel,
        input:[...referenceImages.map(ref=>({type:'image',mime_type:ref.mimeType,data:ref.data})),{type:'text',text:prompt}],
        response_format:{type:'image',background:'transparent',mime_type:'image/png',aspect_ratio:aspectRatio,image_size:imageSize},
      }),
    },requestOptions);
    const part=result?.data?.status==='completed'?result.data.steps?.filter(step=>step.type==='model_output')
      .flatMap(step=>step.content??[]).find(part=>part.type==='image'&&part.data&&part.mime_type==='image/png'):undefined;
    if(part)image={mimeType:part.mime_type,data:part.data};
  }else{
    type Result={candidates?:{content?:{parts?:{thought?:boolean;inlineData?:Partial<ImageReference>}[]}}[]};
    const result=await apiRequest<Result>(
      `https://generativelanguage.googleapis.com/v1beta/models/${config.geminiImageModel}:generateContent`,
      {method:'POST',headers,body:JSON.stringify({
        contents:[{parts:[{text:prompt},...referenceImages.map(inlineData=>({inlineData}))]}],
        generationConfig:{responseModalities:['TEXT','IMAGE'],imageConfig:{aspectRatio,imageSize}}
      })},requestOptions);
    image=result?.data?.candidates?.[0]?.content?.parts?.find(p=>!p.thought&&p.inlineData?.data)?.inlineData;
  }
  signal?.throwIfAborted();
  const ext=image?.mimeType==='image/png'?'.png':image?.mimeType==='image/jpeg'?'.jpg':image?.mimeType==='image/webp'?'.webp':null;
  if(!image?.data || !ext || image.data.length>35_000_000) {
    reportAi('Image generation failed. The image API did not return a usable image.');
    return {error:'The image API did not return a usable image. Check the DM notices and try again.'};
  }
  let output=Buffer.from(image.data,'base64');
  if(nativeAlpha){
    try{
      const png=sharp(output,{limitInputPixels:16_777_216});
      const metadata=await png.metadata();
      const alpha=metadata.hasAlpha?(await png.stats()).channels.at(-1):undefined;
      if(metadata.format!=='png'||!alpha||alpha.min>=16||alpha.max<=127)throw Error('Expected an isolated subject');
    }catch{
      signal?.throwIfAborted();
      reportAi('Nano Banana 3 did not return a usable transparent PNG.');
      return {error:'The image API did not return a usable transparent image. Try again.'};
    }
  }
  signal?.throwIfAborted();
  if(framed){
    try{output=await restoreMapMask(output,framed.framing);}
    catch(error){return {error:error instanceof Error?error.message:'Could not align the AI annotation image. No draft was applied.'};}
  }
  try {
    const filename=`${randomUUID()}${framed?'.png':ext}`;
    await fs.mkdir(config.uploadsDir,{recursive:true});
    await fs.writeFile(path.join(config.uploadsDir,filename),output);
    reportAi(`Gemini image API (${config.geminiImageModel}) completed the image.`);
    return {path:`/uploads/${filename}`};
  } catch {
    reportAi('The API generated an image, but the server could not save it.');
    return {error:'Could not save the generated image.'};
  }
}
