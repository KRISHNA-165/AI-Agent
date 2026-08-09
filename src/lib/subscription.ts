export function subscribeToStepRuns(
  runId: string,
  jwtToken: string,
  onNext: (data: any) => void,
  onError?: (err: any) => void
) {
  if (typeof window === 'undefined' || !runId || !jwtToken) {
    return () => {};
  }

  const wsUrl = (process.env.NEXT_PUBLIC_HASURA_WS_URL || 'ws://localhost:8080/v1/graphql');
  let socket: WebSocket | null = null;
  let isClosed = false;

  try {
    socket = new WebSocket(wsUrl, 'graphql-transport-ws');

    socket.onopen = () => {
      if (isClosed) return;
      socket?.send(
        JSON.stringify({
          type: 'connection_init',
          payload: {
            headers: {
              Authorization: `Bearer ${jwtToken}`
            }
          }
        })
      );
    };

    socket.onmessage = (event) => {
      if (isClosed) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'connection_ack') {
          socket?.send(
            JSON.stringify({
              id: 'step_runs_sub',
              type: 'subscribe',
              payload: {
                query: `
                  subscription WorkflowRunProgress($runId: uuid!) {
                    step_runs(where: { workflow_run_id: { _eq: $runId } }, order_by: { step_order: asc }) {
                      id
                      step_order
                      step_type
                      status
                      input
                      output
                      error
                      attempt_count
                      approved_by
                      approved_at
                      started_at
                      completed_at
                      workflow_run {
                        id
                        status
                        error
                      }
                    }
                  }
                `,
                variables: { runId }
              }
            })
          );
        } else if (msg.type === 'next') {
          onNext(msg.payload?.data);
        }
      } catch (err) {
        console.warn('WebSocket message parse warning:', err);
      }
    };

    socket.onerror = (err) => {
      console.warn('Hasura WebSocket error (falling back to REST stream):', err);
    };
  } catch (err) {
    console.warn('Hasura WebSocket initialization warning:', err);
  }

  return () => {
    isClosed = true;
    if (socket && socket.readyState === WebSocket.OPEN) {
      try {
        socket.send(JSON.stringify({ id: 'step_runs_sub', type: 'complete' }));
        socket.close();
      } catch {
        // Ignore close errors
      }
    }
  };
}
