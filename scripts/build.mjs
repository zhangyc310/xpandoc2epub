#!/usr/bin/env node
// Offline source rebuild using the frozen, already-patched dependency archives.
// Does not change upstream/cabal.project, refs, index, or source files.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { repoRoot } from '../packages/conversion-contract/index.mjs';

const root=repoRoot(), support=path.join(root,'build-support/legacy-math');
let upstream, builddir;
const sha=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
function run(command,args,{capture=false,cwd=root}={}) {
  const r=spawnSync(command,args,{cwd,encoding:'utf8',stdio:capture?['ignore','pipe','pipe']:'inherit',maxBuffer:16*1024*1024,shell:false});
  if(r.status!==0)throw new Error(`${command} failed: ${r.error?.message||r.stderr||r.status}`);
  return (r.stdout||'').trim();
}
function sourceHashes() {
  const tracked=run('git',['ls-files','-z'],{capture:true,cwd:upstream}).split('\0').filter(Boolean);
  const modules=fs.readdirSync(path.join(upstream,'src/Text/Pandoc/Readers/Docx/Math')).filter(p=>p.endsWith('.hs')).map(p=>`src/Text/Pandoc/Readers/Docx/Math/${p}`);
  return Object.fromEntries([...new Set([...tracked,...modules])].sort().filter(p=>fs.existsSync(path.join(upstream,p))&&fs.statSync(path.join(upstream,p)).isFile()).map(p=>[p,sha(path.join(upstream,p))]));
}
function hashFiles(files) {return Object.fromEntries(files.map(p=>[p,sha(path.join(root,p))]));}

try {
  const args=process.argv.slice(2);let check=false,output=path.join(root,'dist');
  for(const arg of args) {
    if(['-h','--help'].includes(arg)) {process.stdout.write('Usage: node scripts/build.mjs [--check] [--output-dir=PATH] [--upstream-dir=PATH] [--build-dir=PATH]\nFirst load the locked GHC-WASI environment. Builds offline; no checkout changes or Git commits.\n');process.exit(0);}
    else if(arg==='--check')check=true;
    else if(arg.startsWith('--upstream-dir='))upstream=path.resolve(arg.slice(15));
    else if(arg.startsWith('--build-dir='))builddir=path.resolve(arg.slice(12));
    else if(arg.startsWith('--output-dir='))output=path.resolve(arg.slice(13));
    else if(!['--target=wasm','--mode=release'].includes(arg))throw new Error(`Unknown build option ${arg}`);
  }
  const lock=read(path.join(root,'build-lock.json'));
  upstream ||= path.join(root,lock.pandoc.sourceDirectory||'upstream');
  if(run('git',['merge-base','HEAD',lock.pandoc.commit],{capture:true,cwd:upstream})!==lock.pandoc.commit)throw new Error('Source checkout does not descend from locked Pandoc commit');
  const compiler=run('wasm32-wasi-ghc',['--numeric-version'],{capture:true});
  const cabal=run('wasm32-wasi-cabal',['--numeric-version'],{capture:true});
  const binaryen=run('wasm-opt',['--version'],{capture:true});
  if(compiler!==lock.ghcWasm.compilerVersion||cabal!==lock.cabal.version||!binaryen.includes(`version ${lock.wasmOpt.binaryenVersion}`))throw new Error('Toolchain differs from build-lock.json');
  for(const a of read(path.join(support,'source-archives.json')).archives) if(sha(path.join(root,a.file))!==a.sha256)throw new Error(`Source archive hash mismatch: ${a.file}`);
  if(sha(path.join(root,'package-lock.json'))!==lock.legacyMath.npmLockSha256)throw new Error('npm dependency lock changed; review build-lock.json');
  for (const entry of read(path.join(support,'preview-dependencies.json')).runtimeFiles) if(sha(path.join(root,entry.file))!==entry.sha256)throw new Error(`Preview dependency changed: ${entry.file}`);
  if(sha(path.join(root,lock.legacyMath.previewSourceLock))!==lock.legacyMath.previewSourceLockSha256)throw new Error('Preview source lock changed');
  if(sha(path.join(root,lock.legacyMath.texmathPatch))!==lock.legacyMath.texmathPatchSha256)throw new Error('texmath patch changed');
  const filesBefore=sourceHashes();
  const sourceTreeSha256=createHash('sha256').update(JSON.stringify(filesBefore)).digest('hex');
  if(check){process.stdout.write(JSON.stringify({ok:true,compiler,cabal,binaryen,sourceTreeSha256,sourceFiles:Object.keys(filesBefore).length})+'\n');process.exit(0);}
  const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'xpandoc-source-build-'));
  try {
    const project=path.join(scratch,'cabal.project');
    const config=fs.readFileSync(path.join(support,'cabal.project.in'),'utf8').replaceAll('@UPSTREAM@',upstream).replaceAll('@SOURCES@',path.join(support,'sources'));
    fs.writeFileSync(project,config);fs.copyFileSync(path.join(support,'cabal.project.freeze'),project+'.freeze');
    const common=['--offline',`--project-file=${project}`,`--builddir=${(builddir||path.join(upstream,'dist-newstyle'))}`];
    run('wasm32-wasi-cabal',['build','pandoc-cli','-j4',...common]);
    const plan=read(path.join(builddir||path.join(upstream,'dist-newstyle'),'cache/plan.json'));
    const actual=plan['install-plan'];
    const locked=read(path.join(support,'dependency-plan.json'))['install-plan'];
    for(const pkg of actual.filter(x=>x['pkg-src-sha256'])) {
      const expected=locked.find(x=>x['pkg-name']===pkg['pkg-name']&&x['pkg-version']===pkg['pkg-version']&&x['component-name']===pkg['component-name']);
      if(!expected||expected['pkg-src-sha256']!==pkg['pkg-src-sha256']||expected['pkg-cabal-sha256']!==pkg['pkg-cabal-sha256'])throw new Error(`Dependency source/revision mismatch: ${pkg['pkg-name']}`);
    }
    const unopt=run('wasm32-wasi-cabal',['list-bin','pandoc-cli:exe:pandoc',...common],{capture:true});
    const optimized=path.join(scratch,'pandoc.wasm');
    run('wasm-opt',['-Oz','--disable-compact-imports',unopt,'-o',optimized]);
    if(JSON.stringify(sourceHashes())!==JSON.stringify(filesBefore))throw new Error('Source files changed during build; output not published');
    fs.mkdirSync(output,{recursive:true});
    for(const [from,name] of [[optimized,'pandoc.wasm'],[optimized,'pandoc-opt.wasm'],[unopt,'pandoc-unopt.wasm']]) {const dest=path.join(output,name);fs.copyFileSync(from,dest+'.tmp');fs.renameSync(dest+'.tmp',dest);}
    const patchNames=fs.readFileSync(path.join(root,'patches/series'),'utf8').split('\n').map(x=>x.trim()).filter(x=>x&&!x.startsWith('#'));
    const manifest={...read(path.join(root,'dist/manifest.json')),pandocTag:lock.pandoc.tag,pandocCommit:lock.pandoc.commit,patchedCommit:run('git',['rev-parse','HEAD'],{capture:true,cwd:upstream}),officialUnpatchedSha256:lock.pandocWasmOfficial.wasmSha256,sha256:sha(optimized),unoptimizedSha256:sha(unopt),sourceWorkingTree:!!run('git',['status','--porcelain'],{capture:true,cwd:upstream})};
    fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
    const provenance={schema:'xpandoc-source-build/1',pandocBase:lock.pandoc.commit,checkoutHead:run('git',['rev-parse','HEAD'],{capture:true,cwd:upstream}),sourceTreeSha256,sourceFiles:filesBefore,patches:hashFiles(patchNames.map(p=>`patches/${p}`)),buildFiles:hashFiles(['build-lock.json','scripts/build.mjs',lock.legacyMath.texmathPatch,'build-support/legacy-math/cabal.project.in','build-support/legacy-math/cabal.project.freeze','build-support/legacy-math/dependency-plan.json','build-support/legacy-math/source-archives.json','build-support/legacy-math/preview-dependencies.json','package-lock.json']),toolchain:{compiler,cabal,binaryen},artifacts:{'pandoc.wasm':manifest.sha256,'pandoc-unopt.wasm':manifest.unoptimizedSha256},notes:['Built offline from current source files. No source commit, branch update or deployment.','Pre-existing upstream/cabal.project is preserved and hashed; compilation uses the separate frozen project.']};
    fs.writeFileSync(path.join(output,'source-build-manifest.json'),JSON.stringify(provenance,null,2)+'\n');
    process.stdout.write(`Built ${path.join(output,'pandoc.wasm')} ${manifest.sha256}\n`);
  } finally {fs.rmSync(scratch,{recursive:true,force:true});}
} catch(err) {process.stderr.write(`Build failed: ${err.message}\n`);process.exitCode=3;}
