import path from 'node:path'
import type { Plugin } from 'vite'

export interface UniSubpackagePlaceholderOptions {
  /**
   * Subpackage root paths in the build output bundle.
   * @example ['pages-sub', 'pages-sub1', 'pages-echarts']
   */
  include?: string[]
  /**
   * Path alias map used to resolve component paths.
   * @default { '@': 'src' }
   */
  aliasMap?: Record<string, string>
  /**
   * Placeholder component name for async subpackage components.
   * @default 'view'
   */
  placeholder?: string
  /**
   * Target uni-app platforms. Defaults to all mini program platforms (`mp-*`).
   * @default ['mp-weixin', 'mp-alipay', 'mp-baidu', 'mp-toutiao', 'mp-qq', 'mp-kuaishou', 'mp-lark', 'mp-jd']
   */
  platforms?: string[]
}

const DEFAULT_MP_PLATFORMS = [
  'mp-weixin',
  'mp-alipay',
  'mp-baidu',
  'mp-toutiao',
  'mp-qq',
  'mp-kuaishou',
  'mp-lark',
  'mp-jd',
]

function normalizeOptions(
  options?: string[] | UniSubpackagePlaceholderOptions,
): Required<UniSubpackagePlaceholderOptions> {
  if (Array.isArray(options)) {
    return {
      include: options,
      aliasMap: { '@': 'src' },
      placeholder: 'view',
      platforms: DEFAULT_MP_PLATFORMS,
    }
  }

  return {
    include: options?.include ?? [],
    aliasMap: options?.aliasMap ?? { '@': 'src' },
    placeholder: options?.placeholder ?? 'view',
    platforms: options?.platforms ?? DEFAULT_MP_PLATFORMS,
  }
}

function isTargetPlatform(platforms: string[]) {
  const current = process.env.UNI_PLATFORM
  return typeof current === 'string' && platforms.includes(current)
}

/**
 * Auto-inject `componentPlaceholder` for cross-subpackage custom components
 * in uni-app mini program builds.
 *
 * Only activates on mini program platforms (`mp-*` by default).
 * H5 / App builds are no-ops — no need to wrap with platform checks in vite.config.
 */
export function uniSubpackagePlaceholder(
  options?: string[] | UniSubpackagePlaceholderOptions,
): Plugin {
  const { include, aliasMap, placeholder, platforms } = normalizeOptions(options)
  const subRoots = [...include].sort((a, b) => b.length - a.length)
  const sortedAliases = Object.keys(aliasMap).sort((a, b) => b.length - a.length)

  const findSubPackage = (filePath: string) =>
    subRoots.find(root => filePath.startsWith(`${root}/`))

  const resolveAlias = (inputPath: string) => {
    for (const alias of sortedAliases) {
      const prefix = alias.endsWith('/') ? alias : `${alias}/`
      if (inputPath.startsWith(prefix)) {
        return inputPath.replace(alias, aliasMap[alias])
      }
    }
    return inputPath
  }

  const normalizeComponentPath = (relativePath: string, baseFile: string) => {
    const aliased = resolveAlias(relativePath)
    const fullPath = path.posix.normalize(
      path.posix.join(path.posix.dirname(baseFile), aliased),
    )
    return fullPath.replace(/\.json$/, '')
  }

  return {
    name: 'vite-plugin-uni-subpackage-placeholder',
    enforce: 'post',
    apply: (_config, { command }) => command === 'build' && isTargetPlatform(platforms),
    generateBundle(_, bundle) {
      for (const [fileName, file] of Object.entries(bundle)) {
        if (!fileName.endsWith('.json') || file.type !== 'asset' || typeof file.source !== 'string') {
          continue
        }

        let json: Record<string, unknown>
        try {
          json = JSON.parse(file.source) as Record<string, unknown>
        }
        catch {
          continue
        }

        const usingComponents = json.usingComponents
        if (!usingComponents || typeof usingComponents !== 'object') {
          continue
        }

        const currentSub = findSubPackage(fileName)
        if (!currentSub) {
          continue
        }

        const additions: Record<string, string> = {}

        for (const [compName, compPath] of Object.entries(usingComponents as Record<string, string>)) {
          const compSub = findSubPackage(normalizeComponentPath(compPath, fileName))
          if (compSub && compSub !== currentSub) {
            additions[compName] = placeholder
          }
        }

        if (Object.keys(additions).length === 0) {
          continue
        }

        const existing = json.componentPlaceholder
        json.componentPlaceholder = {
          ...(existing && typeof existing === 'object' ? existing as Record<string, string> : {}),
          ...additions,
        }
        file.source = JSON.stringify(json, null, 2)
      }
    },
  }
}

export default uniSubpackagePlaceholder
