import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const STATE_VERSION = 1

function emptyState() {
  return {
    version: STATE_VERSION,
    cursors: {},
    candidates: {},
    cache: {},
    pendingRepos: [],
    repoChecks: {},
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * A small atomic JSON store for scan cursors, previously surfaced candidates,
 * and short-lived GitHub response cache entries. It never stores credentials.
 */
export class JsonStore {
  constructor(file) {
    this.file = file
    this.state = this.#load()
  }

  #load() {
    let text
    try {
      text = fs.readFileSync(this.file, 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT') return emptyState()
      throw new Error(`Could not read the worthy_projects cache at ${this.file}: ${error.message}`)
    }
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch (error) {
      throw new Error(`The worthy_projects cache at ${this.file} is not valid JSON: ${error.message}`)
    }
    if (!isRecord(parsed) || parsed.version !== STATE_VERSION
      || !isRecord(parsed.cursors) || !isRecord(parsed.candidates) || !isRecord(parsed.cache)) {
      throw new Error(`The worthy_projects cache at ${this.file} has an unsupported format or version. Move it aside to rebuild it.`)
    }
    if (!Array.isArray(parsed.pendingRepos)) parsed.pendingRepos = []
    if (!isRecord(parsed.repoChecks)) parsed.repoChecks = {}
    return parsed
  }

  save() {
    const directory = path.dirname(this.file)
    fs.mkdirSync(directory, { recursive: true })
    const temporary = `${this.file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    try {
      fs.writeFileSync(temporary, `${JSON.stringify(this.state)}\n`, 'utf8')
      fs.renameSync(temporary, this.file)
    } catch (error) {
      try {
        fs.rmSync(temporary, { force: true })
      } catch {
        // The original write error is the useful one.
      }
      throw new Error(`Could not save the worthy_projects cache at ${this.file}: ${error.message}`)
    }
  }
}
