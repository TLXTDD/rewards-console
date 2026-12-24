#!/usr/bin/env node
/**
 * 静态国际化检查（不启动浏览器）：
 *  1. 收集 apps/web/src/i18n/en-*.ts 里所有英文词条 key。
 *  2. 扫描 Web 源码里所有字面量 t('中文') / translate(lang, '中文') 调用，确认 key 全部存在。
 *  3. 校验英文译文与中文源词条的 {placeholder} 占位符一致（含单复数对象 one/other）。
 *  4. 报告英文译文里残留的中文字符（品牌名 Server酱 除外）供复核。
 *
 * 动态 key（例如 t(option.label)）无法静态展开，由 e2e 英文模式页面巡检覆盖。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WEB = path.join(ROOT, 'apps/web')
const require = createRequire(path.join(WEB, 'package.json'))
const ts = require('typescript')

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(tsx?|mjs)$/.test(entry.name)) out.push(full)
  }
  return out
}

function propertyName(name) {
  if (ts.isStringLiteral(name) || ts.isIdentifier(name) || ts.isNumericLiteral(name)) return name.text
  return null
}

// 与运行时合并顺序一致：common → components → pages；跨文件同名 key 按后者覆盖，仅报告数量。
const dictionaryOrder = ['en-common.ts', 'en-components.ts', 'en-pages.ts']
const dictionary = new Map()
const presentFiles = fs.readdirSync(path.join(WEB, 'src/i18n')).filter((name) => /^en-.*\.ts$/.test(name))
const dictionaryFiles = [
  ...dictionaryOrder.filter((name) => presentFiles.includes(name)),
  ...presentFiles.filter((name) => !dictionaryOrder.includes(name)).sort(),
].map((name) => path.join(WEB, 'src/i18n', name))
let overrides = 0

for (const file of dictionaryFiles) {
  const source = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  let found = 0
  const fileKeys = new Set()
  const visit = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text.startsWith('EN_') &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      for (const property of node.initializer.properties) {
        if (ts.isPropertyAssignment(property)) {
          const key = propertyName(property.name)
          if (key !== null) {
            if (fileKeys.has(key)) {
              console.error(`✗ 同一词典内重复词条 key：${JSON.stringify(key)}（${path.relative(ROOT, file)}）`)
              process.exitCode = 1
            }
            fileKeys.add(key)
            if (dictionary.has(key)) overrides += 1
            dictionary.set(key, { file: path.relative(ROOT, file), node: property.initializer })
            found += 1
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  console.log(`  · ${path.relative(ROOT, file)}：${found} 条`)
}

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort()
const sameSet = (a, b) => a.length === b.length && a.every((value, index) => value === b[index])

const calls = []
for (const file of walk(path.join(WEB, 'src'))) {
  const relative = path.relative(WEB, file)
  if (relative.startsWith('i18n/')) continue
  const source = fs.readFileSync(file, 'utf8')
  const scriptKind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind)
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text
      let arg = null
      if (name === 't') arg = node.arguments[0]
      if (name === 'translate') arg = node.arguments[1]
      if (arg && (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg))) {
        const { line } = sf.getLineAndCharacterOfPosition(arg.getStart(sf))
        calls.push({ file: relative, line: line + 1, source: arg.text })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
}

let missing = 0
let badPlaceholders = 0
let chineseInEnglish = 0
for (const call of calls) {
  const entry = dictionary.get(call.source)
  if (!entry) {
    console.error(`✗ 缺少英文词条：${JSON.stringify(call.source)}（${call.file}:${call.line}）`)
    missing += 1
    continue
  }
  const sourceVars = placeholders(call.source)
  const checkValue = (node, label) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      // 单数形式（one）可以自然省略 {count}（如 "The other account..."），其余占位符仍必须一致。
      const expected = label === 'one' ? sourceVars.filter((name) => name !== 'count') : sourceVars
      const actualRaw = placeholders(node.text)
      const actual = label === 'one' ? actualRaw.filter((name) => name !== 'count') : actualRaw
      if (!actualRaw.every((name) => sourceVars.includes(name)) || !sameSet(expected, actual)) {
        console.error(
          `✗ 占位符不一致：${JSON.stringify(call.source)} → ${label} ${JSON.stringify(node.text)}（${call.file}:${call.line}）`,
        )
        badPlaceholders += 1
      }
      const stripped = node.text.replaceAll('Server酱', '')
      if (/[\u4e00-\u9fff]/.test(stripped)) {
        console.warn(`! 英文译文疑似残留中文：${JSON.stringify(call.source)} → ${JSON.stringify(node.text)}`)
        chineseInEnglish += 1
      }
    }
  }
  if (ts.isStringLiteral(entry.node) || ts.isNoSubstitutionTemplateLiteral(entry.node)) {
    checkValue(entry.node, 'en')
  } else if (ts.isObjectLiteralExpression(entry.node)) {
    for (const property of entry.node.properties) {
      if (ts.isPropertyAssignment(property)) checkValue(property.initializer, propertyName(property.name) ?? '?')
    }
  }
}

console.log(
  `\n静态国际化检查：${calls.length} 个字面量 t() 调用，${dictionary.size} 条生效英文词条（跨词典覆盖 ${overrides}）；` +
    `缺失 ${missing}，占位符不一致 ${badPlaceholders}，英文中含中文待复核 ${chineseInEnglish}。`,
)
if (missing || badPlaceholders) process.exitCode = 1
