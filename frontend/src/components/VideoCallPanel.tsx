"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  OnlineUser,
  WebRTCSignalEvent,
  WebRTCSignalingHandlers,
} from "@/hooks/useSessionSocket";
import type { UserRole } from "@/types/auth";
import type { SessionStatus } from "@/types/session";

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

type CallState =
  | "connecting"
  | "connected"
  | "peer-left"
  | "permission-denied"
  | "left"
  | "ended";

interface VideoCallPanelProps {
  userRole: UserRole;
  sessionStatus: SessionStatus;
  connected: boolean;
  isReplaced: boolean;
  onlineUsers: OnlineUser[];
  emitWebRTCSignal: (
    event: WebRTCSignalEvent,
    payload?: Record<string, unknown>
  ) => void;
  registerWebRTCHandlers: (handlers: WebRTCSignalingHandlers | null) => void;
}

const CALL_STATE_LABELS: Record<CallState, { label: string; style: string }> = {
  connecting: {
    label: "Connecting",
    style: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  },
  connected: {
    label: "Connected",
    style: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
  },
  "peer-left": {
    label: "Peer left",
    style: "border-slate-600 bg-slate-800 text-slate-300",
  },
  "permission-denied": {
    label: "Permission denied",
    style: "border-red-500/40 bg-red-500/10 text-red-300",
  },
  left: {
    label: "Call left",
    style: "border-slate-700 bg-slate-900 text-slate-400",
  },
  ended: {
    label: "Session ended",
    style: "border-slate-700 bg-slate-900 text-slate-400",
  },
};

export default function VideoCallPanel({
  userRole,
  sessionStatus,
  connected,
  isReplaced,
  onlineUsers,
  emitWebRTCSignal,
  registerWebRTCHandlers,
}: VideoCallPanelProps) {
  const [callState, setCallState] = useState<CallState>(
    sessionStatus === "ended" ? "ended" : "connecting"
  );
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [hasRemoteStream, setHasRemoteStream] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [rejoinNonce, setRejoinNonce] = useState(0);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const pendingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const userLeftCallRef = useRef(false);

  const peerRole: UserRole = userRole === "mentor" ? "student" : "mentor";
  const isPeerOnline = onlineUsers.some((u) => u.role === peerRole);

  const isPeerOnlineRef = useRef(isPeerOnline);
  isPeerOnlineRef.current = isPeerOnline;

  const sessionStatusRef = useRef(sessionStatus);
  sessionStatusRef.current = sessionStatus;

  const isReplacedRef = useRef(isReplaced);
  isReplacedRef.current = isReplaced;

  const emitSignalRef = useRef(emitWebRTCSignal);
  emitSignalRef.current = emitWebRTCSignal;

  const closePeerConnection = useCallback(() => {
    const pc = pcRef.current;
    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      pc.close();
      pcRef.current = null;
    }
    pendingCandidatesRef.current = [];
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    setHasRemoteStream(false);
  }, []);

  const stopLocalMedia = useCallback(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, []);

  const flushPendingCandidates = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current;
    pendingCandidatesRef.current = [];
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error("Failed to add queued ICE candidate:", err);
      }
    }
  }, []);

  const createPeerConnection = useCallback(() => {
    closePeerConnection();

    const pc = new RTCPeerConnection(ICE_CONFIG);
    pcRef.current = pc;

    const localStream = localStreamRef.current;
    if (localStream) {
      localStream.getTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });
    }

    const fallbackRemoteStream = new MediaStream();

    pc.ontrack = (event) => {
      const targetStream = event.streams?.[0] ?? fallbackRemoteStream;
      if (!event.streams?.[0]) {
        targetStream.addTrack(event.track);
      }
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = targetStream;
      }
      setHasRemoteStream(true);
      setCallState("connected");
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        emitSignalRef.current("webrtc-ice-candidate", {
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === "connected") {
        setCallState("connected");
      } else if (
        state === "disconnected" ||
        state === "failed" ||
        state === "closed"
      ) {
        if (!userLeftCallRef.current && sessionStatusRef.current !== "ended") {
          setCallState("peer-left");
          setHasRemoteStream(false);
        }
      }
    };

    return pc;
  }, [closePeerConnection]);

  // Mentor always initiates the offer when student is online/ready
  const startOffer = useCallback(async () => {
    if (
      userRole !== "mentor" ||
      !localStreamRef.current ||
      userLeftCallRef.current ||
      sessionStatusRef.current === "ended"
    ) {
      return;
    }

    try {
      setCallState("connecting");
      const pc = createPeerConnection();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      emitSignalRef.current("webrtc-offer", { offer });
    } catch (err) {
      console.error("Failed to create WebRTC offer:", err);
    }
  }, [userRole, createPeerConnection]);

  const handleIncomingOffer = useCallback(
    async (offer: RTCSessionDescriptionInit) => {
      if (
        userRole !== "student" ||
        userLeftCallRef.current ||
        sessionStatusRef.current === "ended"
      ) {
        return;
      }

      if (!localStreamRef.current) {
        pendingOfferRef.current = offer;
        return;
      }

      try {
        setCallState("connecting");
        const pc = createPeerConnection();
        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        await flushPendingCandidates(pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        emitSignalRef.current("webrtc-answer", { answer });
      } catch (err) {
        console.error("Failed to handle WebRTC offer:", err);
      }
    },
    [userRole, createPeerConnection, flushPendingCandidates]
  );

  // Register Socket.io WebRTC signaling callbacks
  useEffect(() => {
    registerWebRTCHandlers({
      onPeerJoined: () => {
        if (!userLeftCallRef.current && sessionStatusRef.current !== "ended") {
          setCallState("connecting");
        }
      },
      onReady: () => {
        if (userRole === "mentor") {
          startOffer();
        }
      },
      onOffer: ({ offer }) => {
        handleIncomingOffer(offer);
      },
      onAnswer: async ({ answer }) => {
        const pc = pcRef.current;
        if (!pc) return;
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(answer));
          await flushPendingCandidates(pc);
        } catch (err) {
          console.error("Failed to set remote answer:", err);
        }
      },
      onIceCandidate: async ({ candidate }) => {
        const pc = pcRef.current;
        if (!pc || !pc.remoteDescription) {
          pendingCandidatesRef.current.push(candidate);
          return;
        }
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.error("Failed to add ICE candidate:", err);
        }
      },
      onPeerLeft: () => {
        closePeerConnection();
        if (!userLeftCallRef.current && sessionStatusRef.current !== "ended") {
          setCallState("peer-left");
        }
      },
      onHangup: () => {
        closePeerConnection();
        if (!userLeftCallRef.current && sessionStatusRef.current !== "ended") {
          setCallState("peer-left");
        }
      },
    });

    return () => {
      registerWebRTCHandlers(null);
    };
  }, [
    userRole,
    registerWebRTCHandlers,
    startOffer,
    handleIncomingOffer,
    flushPendingCandidates,
    closePeerConnection,
  ]);

  // Initialize local camera/mic and clean up on unmount, session end, or tab replacement
  useEffect(() => {
    if (sessionStatus === "ended" || isReplaced) {
      closePeerConnection();
      stopLocalMedia();
      setCallState(sessionStatus === "ended" ? "ended" : "left");
      return;
    }

    if (userLeftCallRef.current) {
      return;
    }

    let cancelled = false;

    async function initMedia() {
      setMediaError(null);
      setCallState("connecting");

      if (!navigator.mediaDevices?.getUserMedia) {
        setCallState("permission-denied");
        setMediaError("Camera/microphone access is not supported in this browser.");
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });

        if (
          cancelled ||
          sessionStatusRef.current === "ended" ||
          isReplacedRef.current ||
          userLeftCallRef.current
        ) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        setMicEnabled(true);
        setCamEnabled(true);

        if (userRole === "mentor" && isPeerOnlineRef.current) {
          startOffer();
        } else if (userRole === "student") {
          if (pendingOfferRef.current) {
            const offer = pendingOfferRef.current;
            pendingOfferRef.current = null;
            handleIncomingOffer(offer);
          } else {
            emitSignalRef.current("webrtc-ready");
          }
        }
      } catch (err) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setCallState("permission-denied");
          setMediaError(
            "Camera or microphone permission was denied. Allow access and reload or click Rejoin Call."
          );
        } else {
          setCallState("permission-denied");
          setMediaError(
            err instanceof Error
              ? err.message
              : "Could not access camera or microphone."
          );
        }
      }
    }

    initMedia();

    return () => {
      cancelled = true;
      closePeerConnection();
      stopLocalMedia();
    };
  }, [
    sessionStatus,
    isReplaced,
    userRole,
    rejoinNonce,
    closePeerConnection,
    stopLocalMedia,
    startOffer,
    handleIncomingOffer,
  ]);

  // Restart WebRTC cleanly after network disconnect -> reconnect
  useEffect(() => {
    if (sessionStatus === "ended" || isReplaced || userLeftCallRef.current) {
      return;
    }

    if (!connected) {
      if (pcRef.current) {
        closePeerConnection();
        setCallState("connecting");
      }
      return;
    }

    if (!localStreamRef.current) {
      return;
    }

    if (userRole === "student") {
      emitSignalRef.current("webrtc-ready");
    } else if (userRole === "mentor" && isPeerOnline && !pcRef.current) {
      startOffer();
    }
  }, [
    connected,
    sessionStatus,
    isReplaced,
    userRole,
    isPeerOnline,
    startOffer,
    closePeerConnection,
  ]);

  function toggleMic() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = next;
    });
    setMicEnabled(next);
  }

  function toggleCamera() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camEnabled;
    stream.getVideoTracks().forEach((track) => {
      track.enabled = next;
    });
    setCamEnabled(next);
  }

  function handleLeaveCall() {
    userLeftCallRef.current = true;
    emitSignalRef.current("webrtc-hangup");
    closePeerConnection();
    stopLocalMedia();
    setCallState("left");
  }

  function handleRejoinCall() {
    userLeftCallRef.current = false;
    setMediaError(null);
    setRejoinNonce((n) => n + 1);
  }

  const badge = CALL_STATE_LABELS[callState];

  return (
    <section className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900/70">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/60 px-4 py-3">
        <div className="flex items-center gap-3">
          <h3 className="text-sm font-semibold text-slate-100">
            1-on-1 Video Call
          </h3>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.style}`}
          >
            {badge.label}
          </span>
        </div>

        {sessionStatus !== "ended" && !isReplaced && (
          <div className="flex flex-wrap items-center gap-2">
            {callState === "left" || callState === "permission-denied" ? (
              <button
                type="button"
                onClick={handleRejoinCall}
                className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
              >
                Rejoin Call
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    micEnabled
                      ? "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                      : "border-red-500/40 bg-red-500/10 text-red-300"
                  }`}
                >
                  {micEnabled ? "Mic On" : "Mic Off"}
                </button>
                <button
                  type="button"
                  onClick={toggleCamera}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    camEnabled
                      ? "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
                      : "border-red-500/40 bg-red-500/10 text-red-300"
                  }`}
                >
                  {camEnabled ? "Camera On" : "Camera Off"}
                </button>
                <button
                  type="button"
                  onClick={handleLeaveCall}
                  className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                >
                  Leave Call
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {mediaError && (
        <div className="border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-300">
          {mediaError}
        </div>
      )}

      <div className="relative flex h-56 w-full items-center justify-center bg-slate-950 md:h-64">
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`h-full w-full object-contain ${
            hasRemoteStream ? "block" : "hidden"
          }`}
        />

        {!hasRemoteStream && (
          <p className="px-4 text-center text-sm text-slate-400">
            {callState === "ended"
              ? "Session ended. Video call closed."
              : callState === "left"
              ? "You left the call."
              : callState === "peer-left"
              ? `${peerRole === "mentor" ? "Mentor" : "Student"} left the call.`
              : callState === "permission-denied"
              ? "Camera/microphone permission required."
              : isPeerOnline
              ? "Connecting video..."
              : `Waiting for ${peerRole} to join video...`}
          </p>
        )}

        <div className="absolute bottom-3 right-3 h-24 w-36 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-lg sm:h-28 sm:w-44">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full scale-x-[-1] object-cover"
          />
          <span className="absolute bottom-1 left-1.5 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
            You {!camEnabled ? "(Cam off)" : ""}
          </span>
        </div>
      </div>
    </section>
  );
}
