// P2, satellite half: the reporting satellite declares the grant it enforces, by augmentation.
import type {} from './p2_grant_registry.js'

declare module './p2_grant_registry.js' {
  interface PlatformGrantRegistry {
    'reporting:read': true
  }
}
