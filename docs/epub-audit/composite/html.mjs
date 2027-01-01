import fs from 'node:fs';
import {convertDocxToHtml} from '../../../docx-js/packages/sdk/dist/index.js';
const {html}=await convertDocxToHtml(fs.readFileSync(new URL('./layers.docx',import.meta.url)),{mode:'standalone'});
console.log(html);
