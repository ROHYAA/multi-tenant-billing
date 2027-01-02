package com.mtbs.shared.adapter.storage;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

@Entity
@Table(name = "stored_files")
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class StoredFile {

    @Id
    @Column(name = "storage_key", length = 500)
    private String storageKey;

    @Column(nullable = false)
    private byte[] content;
}
