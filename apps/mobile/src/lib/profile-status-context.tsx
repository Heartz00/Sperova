import { createContext, useCallback, useContext, useEffect, useState, type PropsWithChildren } from "react";
import { supabase } from "./supabase";
import { useAuth } from "./auth-context";

interface ProfileStatusValue {
  isLoading: boolean;
  hasProfile: boolean;
  /** Call after successfully creating a profile so the root layout's Stack.Protected guard re-evaluates and redirects off onboarding. */
  refetch: () => void;
}

const ProfileStatusContext = createContext<ProfileStatusValue | null>(null);

export function ProfileStatusProvider({ children }: PropsWithChildren) {
  const { session } = useAuth();
  const userId = session?.user.id;

  const [isLoading, setIsLoading] = useState(true);
  const [hasProfile, setHasProfile] = useState(false);
  const [refetchTick, setRefetchTick] = useState(0);

  useEffect(() => {
    if (!userId) {
      setIsLoading(false);
      setHasProfile(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);

    supabase
      .from("profiles")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setHasProfile(Boolean(data));
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [userId, refetchTick]);

  const refetch = useCallback(() => setRefetchTick((t) => t + 1), []);

  return (
    <ProfileStatusContext.Provider value={{ isLoading, hasProfile, refetch }}>{children}</ProfileStatusContext.Provider>
  );
}

export function useProfileStatus(): ProfileStatusValue {
  const ctx = useContext(ProfileStatusContext);
  if (!ctx) throw new Error("useProfileStatus must be used within ProfileStatusProvider");
  return ctx;
}
