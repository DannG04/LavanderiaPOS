import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/ipc";

import { type AuthStatus, authStatusSchema, type User, userSchema } from "./schemas";

export const authKeys = {
  status: ["auth", "status"] as const,
  loginUsers: ["auth", "login-users"] as const,
};

export function useAuthStatus() {
  return useQuery({
    queryKey: authKeys.status,
    queryFn: () => call("get_auth_status", authStatusSchema),
    staleTime: Infinity,
  });
}

export function useLoginUsers() {
  return useQuery({
    queryKey: authKeys.loginUsers,
    queryFn: () => call("list_login_users", z.array(userSchema)),
  });
}

function useSetSession() {
  const queryClient = useQueryClient();
  return (user: User | null) => {
    queryClient.setQueryData<AuthStatus>(authKeys.status, { needsSetup: false, user });
  };
}

export function useLogin() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: (input: { userId: number; pin: string }) => call("login", userSchema, input),
    onSuccess: setSession,
  });
}

export function useCreateInitialAdmin() {
  const setSession = useSetSession();
  return useMutation({
    mutationFn: (input: { name: string; pin: string }) =>
      call("create_initial_admin", userSchema, input),
    onSuccess: setSession,
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const setSession = useSetSession();
  return useMutation({
    mutationFn: () => call("logout", z.null()),
    onSuccess: () => {
      setSession(null);
      // Drop cached business data from the previous session.
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== "auth",
      });
    },
  });
}
