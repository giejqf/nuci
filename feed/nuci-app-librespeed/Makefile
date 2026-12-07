# SPDX-License-Identifier: Apache-2.0
include $(TOPDIR)/rules.mk
NUCI_APP_ID:=librespeed
NUCI_APP_TITLE:=NuCI app: LibreSpeed
NUCI_APP_DEPENDS:=+librespeed-common
NUCI_APP_EXTRA_DEPENDS:=librespeed-common (>=1.0.0-r2)
PKG_VERSION:=0.6.0
PKG_RELEASE:=1
include ../nuci-app.mk
$(eval $(call BuildPackage,$(PKG_NAME)))
