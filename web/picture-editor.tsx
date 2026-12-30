import { useState } from 'react';
import { api, errorText, uploadPath, type Attachment } from './api';
import { drawings, type DrawingName } from './drawings';
import { pictureName } from './images';
import { PhotoSearch } from './photo-search';
import { PictureChooser } from './picture-chooser';
import { DrawingMark } from './pictures';
import { Feedback } from './ui';

const longest = 1600;
const emojis = ['🤖','💡','🔧','🔩','⚙️','🔋','🔌','🎧','🎮','🎲','🎨','🎁','🚗','🚲','✈️','🚀','🪴','🐉','🗡️','🏠','🛏️','🖨️','⌨️','📷'];

type Icons = { icon: string; suggested: DrawingName; choose: (icon: string) => Promise<void> };

function IconChooser({ icons,close }: { icons: Icons; close: () => void }) {
  const [emoji,setEmoji] = useState(icons.icon.startsWith('drawing:') ? '' : icons.icon);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function choose(icon: string) {
    setBusy(true);setError('');
    try { await icons.choose(icon);close(); }
    catch (failure) { setError(errorText(failure));setBusy(false); }
  }
  return <div className="icon-chooser">
    <Feedback error={error} />
    <div className="icon-grid">
      <button type="button" className="icon-automatic" disabled={busy} aria-pressed={!icons.icon} onClick={() => void choose('')}><DrawingMark drawing={icons.suggested} /><span>Automatic</span></button>
      {(Object.keys(drawings) as DrawingName[]).map(name => <button type="button" key={name} className={drawings[name].tint} disabled={busy} title={drawings[name].label} aria-label={drawings[name].label}
        aria-pressed={icons.icon === 'drawing:' + name} onClick={() => void choose('drawing:' + name)}><DrawingMark drawing={name} /></button>)}
    </div>
    <div className="icon-grid is-emoji">{emojis.map(value => <button type="button" key={value} disabled={busy} aria-pressed={icons.icon === value} onClick={() => void choose(value)}>{value}</button>)}</div>
    <form className="photo-search" onSubmit={event => { event.preventDefault();void choose(emoji.trim()); }}>
      <label className="field">Any emoji<input required value={emoji} maxLength={40} onChange={event => setEmoji(event.target.value)} /></label>
      <button className="button" disabled={busy}>Use emoji</button>
    </form>
    <p className="muted-text">Automatic picks a drawing from the project&rsquo;s name and category.</p>
    <div className="form-actions"><button type="button" className="button" disabled={busy} onClick={close}>Cancel</button></div>
  </div>;
}

/** Gives a record its main picture. `save` stores the uploaded file's ID, or null to go back to the drawing. Projects can also have an icon. */
export function PictureEditor({ target,id,name,picture,icons,save,close }: {
  target: string; id: string; name: string; picture: string; icons?: Icons; save: (fileId: string | null) => Promise<void>; close: () => void;
}) {
  const [way,setWay] = useState('Your photo');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const upload = async (file: File) => {
    const { id:fileId } = await api<Attachment>(uploadPath(target,id,file),{ method:'POST',file });
    await save(fileId);
    close();
  };
  return <section className="panel inset" aria-label="Picture">
    <div className="quote-head"><h3>{picture || icons?.icon ? 'Change picture' : 'Add a picture'}</h3>
      {picture && <button className="text-action" disabled={busy} onClick={async () => {
        setBusy(true);setError('');
        try { await save(null);close(); }
        catch (failure) { setError(errorText(failure));setBusy(false); }
      }}>Remove picture</button>}</div>
    <Feedback error={error} />
    <div className="segmented picture-ways" role="group" aria-label="Kind of picture">{['Your photo',...(icons ? ['Icons'] : []),'Find a photo'].map(item =>
      <button type="button" key={item} aria-pressed={way === item} onClick={() => setWay(item)}>{item}</button>)}</div>
    {way === 'Icons' && icons ? <IconChooser icons={icons} close={close} />
      : way === 'Find a photo' ? <PhotoSearch name={name} longest={longest} close={close} save={upload} />
        : <PictureChooser label="Choose a picture" longest={longest} name={pictureName(name,'picture')} note={'Friends cannot see it.' + (picture ? ' The old picture stays in Files.' : '')} submit="Save picture" close={close} save={upload} />}
  </section>;
}
