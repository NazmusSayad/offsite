import { Delete02Icon } from '@hugeicons/core-free-icons'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { baseName, type Entry } from '@/features/files/explorer'

export function DeletePrompt(props: {
  entries: Entry[]
  onConfirm: () => void
}) {
  const single = props.entries.length === 1 ? props.entries[0] : null
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>
          {single === null
            ? `Delete ${props.entries.length} items?`
            : `Delete '${baseName(single.path)}'?`}
        </AlertDialogTitle>
        <AlertDialogDescription>
          {single === null &&
            props.entries.some((entry) => entry.folder) &&
            'These items and everything in them will be permanently deleted.'}
          {single === null &&
            props.entries.every((entry) => !entry.folder) &&
            'These files will be permanently deleted.'}
          {single?.folder === true &&
            'This folder and everything in it will be permanently deleted.'}
          {single?.folder === false && 'This file will be permanently deleted.'}
        </AlertDialogDescription>
        {single === null && (
          <ul className="text-muted-foreground max-h-40 overflow-y-auto text-sm">
            {props.entries.map((entry) => (
              <li key={entry.path} className="truncate">
                {entry.path}
              </li>
            ))}
          </ul>
        )}
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          icon={Delete02Icon}
          onClick={props.onConfirm}
        >
          Delete
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  )
}
