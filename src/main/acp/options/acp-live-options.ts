import { isCurrentOpenSession } from '../session/children/acp-structured-child'
import { acpEffortOption, acpSelectChoices } from './acp-select-choices'
import { keepsSessionStartModel } from '../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { withLiveCatalogListing } from '../../native-chat/agent-model-catalog/agent-model-catalog-entry'
import type { AcpStructuredSession } from '../session/acp-structured-session-contract'
import { acpSessionAcceptsImages } from '../protocol/acp-image-capability'

export async function readAcpLiveOptions(session: AcpStructuredSession, fence: number) {
  const acceptsImages = await acpSessionAcceptsImages(session)
  // Only startup establishes config resolution; later reads may reflect changed picks.
  const options = withLiveCatalogListing(session.options.read())
  const steering: 'inject' | 'queue' =
    session.turns?.steersMail || session.options.hasSteerCommand ? 'inject' : 'queue'
  const effort =
    keepsSessionStartModel(session.spec.agent) && isCurrentOpenSession(session, fence)
      ? acpEffortOption(session.options.configOptions)
      : null
  return {
    ...options,
    ...(effort
      ? {
          sessionEfforts: acpSelectChoices(effort).map(({ value, name }) => ({
            value,
            label: name
          }))
        }
      : {}),
    current: {
      ...options.current,
      reportedPermissionMode: session.options.reportedPermissionMode(session.permissionModes)
    },
    acceptsImages,
    steering
  }
}
