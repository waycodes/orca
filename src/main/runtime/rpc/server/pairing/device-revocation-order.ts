import type { DeviceEntry } from './device-entry'

/** Revoke children before parents, including browser key upgrades and grants minted in terminals. */
export function deviceRevocationOrder(
  devices: readonly DeviceEntry[],
  roots: readonly DeviceEntry[]
): DeviceEntry[] {
  const plan: DeviceEntry[] = []
  const visited = new Set<string>()
  const visit = (device: DeviceEntry): void => {
    if (visited.has(device.deviceId)) {
      return
    }
    visited.add(device.deviceId)
    for (const child of devices) {
      if (
        child.parentDeviceId === device.deviceId ||
        child.forkedFrom === device.deviceId ||
        child.createdByDeviceId === device.deviceId
      ) {
        visit(child)
      }
    }
    plan.push(device)
  }
  roots.forEach(visit)
  return plan
}
