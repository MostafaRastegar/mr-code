```rust,no_run
use mrcode_session::ConfigurationStore;
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let config = ConfigurationStore::new(PathBuf::from("/repo/.mrcode/settings.json"))?;
    let settings = config.snapshot(None);
    println!("Settings: {:?}", settings);

    Ok(())
}
```
