import {generatePressPlates, generatePrintDielinePdf, generatePrintDielineTiff} from "./dieline-render.js";
import {makeZip} from "./studio.js";

self.onmessage = async ({data}) => {
  try {
    const {layout, options, kind, files} = data;
    const onProgress = value => self.postMessage({progress:value});
    const opts = {...options, kind, onProgress};
    let result;
    if (kind === "archive") result = makeZip(files, onProgress);
    else if (kind === "plates") result = await generatePressPlates(layout, opts);
    else if (kind === "tiff") result = await generatePrintDielineTiff(layout, opts);
    else result = await generatePrintDielinePdf(layout, opts);
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error:error.message || String(error)});
  }
};
