#!/usr/bin/env node
'use strict'
const { execFileSync } = require('child_process')
const path = require('path')

/**
 * electron-builder afterPack hook:
 * Ensures unsigned macOS builds (when CSC_LINK is not configured) receive a clean
 * deep ad-hoc signature (`codesign --force --deep --sign -`) so macOS Apple Silicon
 * and Sequoia only require removing the browser quarantine attribute (`xattr -cr`).
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  if (process.env.CSC_LINK && process.env.CSC_LINK.trim() !== '') {
    console.log('[adhoc-sign-mac] CSC_LINK present; skipping ad-hoc signing.')
    return
  }

  const appName = context.packager.appInfo.productFilename
  const appPath = path.join(context.appOutDir, `${appName}.app`)
  console.log(`[adhoc-sign-mac] Deep ad-hoc signing ${appPath}...`)
  try {
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], {
      stdio: 'inherit'
    })
    console.log('[adhoc-sign-mac] Ad-hoc signature applied successfully.')
  } catch (err) {
    console.warn('[adhoc-sign-mac] Ad-hoc signing warning:', err.message)
  }
}
