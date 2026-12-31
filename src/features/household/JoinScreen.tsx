import { useQueryClient } from '@tanstack/react-query'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, Card, Loading, Pill, Screen, SectionHeader, Text } from '@/components'
import { SignInScreen } from '@/features/account/SignInScreen'
import { useAccount } from '@/features/account/store'
import { api } from '@/lib/api/client'
import { useInvitePreview } from '@/lib/api/hooks'
import { ApiError } from '@/lib/api/http'
import { INVITES } from '@/lib/strings'
import { colors, space } from '@/theme/tokens'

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
  /** Who they are in the household: a person's id, `null` for none of them, undefined until they say. */
  const [picked, setPicked] = useState<string | null | undefined>(undefined)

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
  const people = preview.data.people ?? []
  const me = picked === undefined ? (preview.data.suggestedPersonId ?? undefined) : picked
  // Joining without saying who they are is how someone ends up listed twice.
  const undecided = people.length > 0 && me === undefined
  const join = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await api.acceptInvite(token, me ?? undefined)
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
      {people.length ? (
        <Card>
          <SectionHeader title={INVITES.whoTitle} hint={INVITES.whoHint(name)} />
          <View style={styles.who}>
            {people.map((p) => (
              <Pill
                key={p.id}
                label={p.name}
                selected={me === p.id}
                onPress={() => setPicked(p.id)}
              />
            ))}
            <Pill label={INVITES.whoNone} selected={me === null} onPress={() => setPicked(null)} />
          </View>
        </Card>
      ) : null}
      {error ? (
        <Text color={colors.danger} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Button
        label={INVITES.joinButton(name)}
        disabled={undecided}
        loading={busy}
        onPress={() => void join()}
      />
      <Button label={INVITES.goToPlan} variant="ghost" onPress={goToPlan} />
    </Screen>
  )
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
})
