import { useState, useEffect } from "react";
import { useQueryClient } from "react-query";
import { getAppMode, setAppMode, onAppModeChange } from "../utils/appMode";
import useOnlineStatus from "./useOnlineStatus";

const useAppMode = () => {
  const [appMode, setAppModeState] = useState(getAppMode());
  const rawOnline = useOnlineStatus();
  const queryClient = useQueryClient();

  useEffect(() => {
    const offModeChange = onAppModeChange((mode) => setAppModeState(mode));

    return () => {
      offModeChange();
    };
  }, []);

  // Mode switch hote hi poori app ka cached data (dashboard, orders, menu,
  // sab kuch) stale mark karke turant refetch karwao — warna offline mein
  // fetch hui purani/zero values online aane ke baad bhi screen pe atki
  // reh jaati hain jab tak page manually reload na ho.
  const startOfflineMode = () => {
    setAppMode("offline");
    queryClient.invalidateQueries();
  };
  const goOnlineMode = () => {
    setAppMode("online");
    queryClient.invalidateQueries();
  };

  return { appMode, rawOnline, startOfflineMode, goOnlineMode };
};

export default useAppMode;
