import type { PreloadApi } from '../../../../../preload/api-types'
import { waitForPromiseWithSignal } from '../../../../../shared/concurrency/abort-signal-reason'
import { enqueueRuntimeSubscription } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-subscription-queue'
import { isTimedPRRead } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-call-queue'
import type { WebRuntimeSubscriptionRegistration } from './web-runtime-crew-subscription'
import { resolveWebRuntimeRoute } from '../../runtime/client/web-runtime-calls'
import {
  manuallyDisconnectedEnvironmentIds,
  manuallyDisconnectedResponse,
  runtimeCallQueuePool
} from '../../runtime/client/web-runtime-session'

export function createWebRuntimeEnvironmentSubscriber(
  pendingSubscriptions: Map<string, WebRuntimeSubscriptionRegistration>
): PreloadApi['runtimeEnvironments']['subscribe'] {
  return async (
    {
      selector,
      method,
      params,
      timeoutMs,
      subscriptionId,
      expectedEnvironmentPairingRevision,
      expectedEnvironmentRuntimeId
    },
    callbacks
  ) => {
    const controller = new AbortController()
    if (subscriptionId) {
      if (pendingSubscriptions.has(subscriptionId)) {
        throw new Error('Subscription id already exists')
      }
      pendingSubscriptions.set(subscriptionId, { controller })
    }
    try {
      const route = await waitForPromiseWithSignal(
        resolveWebRuntimeRoute(selector, expectedEnvironmentPairingRevision),
        controller.signal
      )
      const { environment } = route
      const assertConnected = (): void => {
        route.assertCurrent()
        if (manuallyDisconnectedEnvironmentIds.has(environment.id)) {
          throw new Error('runtime_manually_disconnected')
        }
      }
      const subscription = await enqueueRuntimeSubscription(
        runtimeCallQueuePool,
        environment.id,
        method,
        params,
        async (complete) => {
          assertConnected()
          const client = await waitForPromiseWithSignal(
            Promise.resolve(route.client()),
            controller.signal
          )
          assertConnected()
          return client.subscribe(
            method,
            params,
            {
              ...callbacks,
              onError: (error) => {
                complete()
                callbacks.onError?.(error)
              },
              onClose: () => {
                complete()
                callbacks.onClose?.()
              },
              onResponse: (response) => {
                complete()
                try {
                  route.assertCurrent()
                } catch (error) {
                  callbacks.onError?.({
                    code: 'runtime_environment_changed',
                    message: String(error)
                  })
                  callbacks.onClose?.()
                  controller.abort()
                  return
                }
                const result = manuallyDisconnectedEnvironmentIds.has(environment.id)
                  ? manuallyDisconnectedResponse(environment)
                  : response
                route.acceptResponse(result)
                callbacks.onResponse(result)
              }
            },
            {
              timeoutMs,
              signal: controller.signal,
              expectedEnvironmentRuntimeId,
              beforeSend: assertConnected
            }
          )
        },
        (handle) => handle.unsubscribe(),
        controller.signal
      )
      try {
        assertConnected()
      } catch (error) {
        subscription.unsubscribe()
        throw error
      }
      return isTimedPRRead(method, params)
        ? { ...subscription, unsubscribe: () => controller.abort() }
        : subscription
    } finally {
      if (subscriptionId && pendingSubscriptions.get(subscriptionId)?.controller === controller) {
        pendingSubscriptions.delete(subscriptionId)
      }
    }
  }
}
