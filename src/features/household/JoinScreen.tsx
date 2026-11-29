import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useState } from 'react'

import { Button, Card, Loading, Screen, Text } from '@/components'
import { SignInScreen } from '@/features/account/SignInScreen'
import { useAccount } from '@/features/account/store'
import { api } from '@/lib/api/client'
import { useInvitePreview } from '@/lib/api/hooks'
import { ApiError } from '@/lib/api/http'
import { INVITES } from '@/lib/strings'
import { colors } from '@/theme/tokens'

/** What an invite link (`/join/<token>`) opens: sign in, see whose household it is, join. */
export function JoinScreen() {
  const { token } = useLocalSearchParams<{ token: string }>()
  const { status } = useAccount()
  // Signing in comes first: the preview is an account-only call. A social sign-in returns here.
  if (status === 'unknown') return <Loading />
  if (status === 'signedOut')
    return <SignInScreen returnTo={`/join/${token}`} reason="Sign in to join the household" />
  return <Invite token={token} />
}

function Invite({ token }: { token: string }) {
  const router = useRouter()
  const qc = useQueryClient()
  const preview = useInvitePreview(token)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const goToPlan = () => router.replace('/' as never)

  if (preview.isLoading) return <Loading />
  if (!preview.data) {
    const gone = preview.error instanceof ApiError && preview.error.status === 404
    return (
      <Screen title={gone ? INVITES.gone : 'Couldn’t open the invite'}>
        <Text color={colors.muted}>
          {gone ? INVITES.goneBody : (preview.error as Error | null)?.message}
        </Text>
        <Button label={INVITES.goToPlan} onPress={goToPlan} />
      </Screen>
    )
  }

  const name = preview.data.householdName
  const join = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await api.acceptInvite(token)
      // The whole household changed under every cached query.
      await qc.invalidateQueries()
      if (!res.joined) setError(INVITES.already)
      goToPlan()
    } catch (e) {
      setBusy(false)
      if (e instanceof ApiError && e.status === 409) setError(INVITES.conflict)
      else if (e instanceof ApiError && e.status === 404) setError(INVITES.goneBody)
      else setError(e instanceof Error ? e.message : 'Couldn’t join. Please try again.')
    }
  }

  return (
    <Screen title={INVITES.joinTitle(name)} subtitle={INVITES.joinLead(name)}>
      <Card>
        <Text>{INVITES.joinWhat}</Text>
      </Card>
      {error ? (
        <Text color={colors.danger} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button label={INVITES.joinButton(name)} loading={busy} onPress={() => void join()} />
      <Button label={INVITES.goToPlan} variant="ghost" onPress={goToPlan} />
    </Screen>
  )
}
