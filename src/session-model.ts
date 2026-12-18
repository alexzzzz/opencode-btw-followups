import {
  locatedSessionModel,
  locatedSessionModelName,
  type ModelLocation,
  type ReasoningModel,
  type SessionModel,
  type SessionModelLookup,
} from "./reasoning.ts"

type SessionInfo = {
  readonly model?: SessionModel
  readonly location?: ModelLocation
}

export type SessionModelData = {
  readonly session: {
    readonly get: (sessionID: string) => SessionInfo | undefined
  }
  readonly location: {
    readonly model: {
      readonly list: (location?: ModelLocation) => readonly ReasoningModel[] | undefined
    }
  }
}

const lookup = (data: SessionModelData, sessionID: string): SessionModelLookup => {
  const info = data.session.get(sessionID)
  return {
    own: info?.model,
    location: info?.location,
    list: (location?: ModelLocation) => data.location.model.list(location),
  }
}

export const sessionModel = (
  data: SessionModelData,
  sessionID: string,
): ReasoningModel | undefined => locatedSessionModel(lookup(data, sessionID))

export const sessionModelName = (data: SessionModelData, sessionID: string): string | undefined =>
  locatedSessionModelName(lookup(data, sessionID))
