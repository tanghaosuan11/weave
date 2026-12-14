import {
  routeRelationsDetailed,
  type RouteWorkerRequest,
  type RouteWorkerResponse,
} from "./route-engine";

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RouteWorkerRequest>) => void) | null;
  postMessage(message: RouteWorkerResponse): void;
};

/**
 * Exact obstacle-avoiding route pass. Runs off the main thread so a long A*
 * search cannot freeze canvas interaction.
 */
scope.onmessage = (event) => {
  const { requestId, geometry } = event.data;
  const result = routeRelationsDetailed(geometry, { allowOrthogonal: true });
  scope.postMessage({ requestId, result });
};
